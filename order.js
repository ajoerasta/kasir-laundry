"use strict";

// order.js
// Modul order: layar order baru, daftar order, pelunasan, batal, shift.
// Script biasa (bukan modul). Pakai sb, el, halaman, pesan, rpc, aman, akun dari inti.js.
// Semua tulis lewat RPC. Tidak ada insert langsung ke order/order_item/pembayaran.

const METODE = ["tunai", "transfer", "qris"];
const STATUS_ORDER = ["masuk", "proses", "selesai", "diambil", "batal"];
const TRANSISI_VALID = {
  masuk: ["proses", "batal"],
  proses: ["selesai", "batal"],
  selesai: ["diambil"],
  diambil: [],
  batal: []
};

// rupiah() sudah didefinisikan di owner.js, jangan dideklarasikan ulang
const buatKunci = () => crypto.randomUUID();

// ============================================================
// SHIFT
// ============================================================

// Tabel shift TIDAK punya kasir_id. Cukup cek ditutup_pada null.
async function shiftTerbuka() {
  const { data, error } = await sb
    .from("shift")
    .select("*")
    .is("ditutup_pada", null)
    .order("dibuka_pada", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

async function bukaShift(modal) {
  await rpc("buka_shift", { p_modal: Number(modal) });
}

// Minta modal awal lewat layar, lalu buka shift. Resolve setelah shift terbuka.
function mintaModalAwal() {
  // simpan layar sekarang supaya bisa dikembalikan setelah shift dibuka
  const sebelumnya = [...app.childNodes];
  const pulihkan = () => app.replaceChildren(...sebelumnya);
  return new Promise((resolve, reject) => {
    const modal = el("input", {
      type: "number", inputmode: "numeric", min: 0, step: 1,
      required: true, placeholder: "0"
    });
    halaman("Buka shift", "Isi modal awal di laci kasir", [
      el("form", {
        class: "card",
        onsubmit: aman(async ev => {
          ev.preventDefault();
          try {
            await bukaShift(modal.value);
            pesan("Shift dibuka", true);
            pulihkan();
            resolve();
          } catch (e) {
            pesan(terjemah(e));
          }
        })
      },
        el("label", {}, "Modal awal (Rp)"), modal,
        el("button", { type: "submit" }, "Buka shift")),
      el("button", { class: "plain", onclick: () => { pulihkan(); reject(new Error("Shift belum dibuka")); } }, "Kembali")
    ]);
  });
}

// Pastikan shift terbuka sebelum transaksi tunai.
async function pastikanShift() {
  const s = await shiftTerbuka();
  if (!s) await mintaModalAwal();
}

// ============================================================
// SIMPAN ORDER (RPC)
// ============================================================

async function rpcSimpanOrder(p) {
  const data = await rpc("simpan_order", {
    p_kunci: p.kunci,
    p_items: p.items.map(it => ({
      layanan_id: it.layanan_id,
      qty: Number(it.qty)
    })),
    p_pelanggan: p.pelanggan || null,
    p_nama: p.nama || null,
    p_hp: p.hp || null,
    p_alamat: p.alamat || null,
    p_potong: Number(p.potong || 0),
    p_keterangan: p.keterangan || null,
    p_ongkir: Number(p.ongkir || 0),
    p_diskon: Number(p.diskon || 0),
    p_bayar: Number(p.bayar || 0),
    p_metode: p.metode || "tunai"
  });
  const h = Array.isArray(data) ? data[0] : data;
  if (!h) throw new Error("RPC simpan_order tidak mengembalikan data");
  return h;
}

async function rpcBayarOrder(p) {
  const data = await rpc("bayar_order", {
    p_kunci: p.kunci,
    p_order: p.order,
    p_jumlah: Number(p.jumlah),
    p_metode: p.metode || "tunai"
  });
  const h = Array.isArray(data) ? data[0] : data;
  if (!h) throw new Error("RPC bayar_order tidak mengembalikan data");
  return h;
}

// ============================================================
// BERANDA KASIR (dipanggil dari login.js)
// ============================================================

function layarBeranda() {
  modeOwner = false;
  halaman("Halo, " + staf.nama, akun.laundry, [
    el("div", { class: "card" }, el("h2", {}, "Kasir"), "Pilih menu di bawah."),
    el("button", { onclick: aman(layarOrderBaru) }, "➕ Order baru"),
    el("button", { class: "soft", onclick: aman(layarDaftarOrder) }, "📋 Daftar order"),
    el("button", { class: "soft", onclick: aman(layarPilihOwner) }, "🔑 Mode Owner"),
    el("button", { onclick: aman(async () => { await rpc("keluar_staf"); await layarNama(); }) }, "Ganti orang")
  ]);
}

// ============================================================
// LAYAR ORDER BARU
// ============================================================

async function layarOrderBaru() {
  // state form
  const state = {
    kunci: buatKunci(),          // sekali per order
    pelanggan: null,             // {id, nama, hp}
    items: [],                   // [{layanan_id, nama, satuan, harga, qty}]
    potong: 0,
    keterangan: "",
    ongkir: 0,
    diskon: 0,
    bayar: 0,
    metode: "tunai"
  };

  // muat layanan aktif
  const { data: layanan, error } = await sb.from("layanan")
    .select("id,nama,harga,satuan,paket,lama_jam")
    .eq("aktif", true)
    .order("nama");
  if (error) throw error;

  const wadah = el("div", {});

  function hitungTotal() {
    const sub = state.items.reduce((a, it) => a + it.harga * it.qty, 0);
    return Math.max(sub - state.diskon + state.ongkir, 0);
  }

  function gambar() {
    const total = hitungTotal();
    const sisa = Math.max(total - state.bayar, 0);

    // --- bagian pelanggan ---
    const pelangganBox = el("div", { class: "card" },
      el("h2", {}, "Pelanggan"),
      state.pelanggan || state.namaBaru
        ? el("div", { class: "row" },
            el("div", {}, (state.pelanggan || state.namaBaru).nama,
              el("small", {}, ((state.pelanggan || state.namaBaru).hp || "") + (state.pelanggan ? "" : " · baru"))),
            el("button", { class: "soft", onclick: () => { state.pelanggan = state.namaBaru = null; gambar(); } }, "Ganti"))
        : el("button", { class: "soft", onclick: aman(pilihPelanggan) }, "Cari / tambah pelanggan")
    );

    // --- bagian layanan ---
    const pilihLayanan = (paket) => {
      const isi = layanan.filter(l => l.paket === paket);
      if (isi.length === 0) return false;
      return el("div", { class: "card" },
        el("h2", {}, paket === "express" ? "⚡ Express" : "Reguler"),
        ...isi.map(l => el("div", { class: "row" },
          el("div", {}, l.nama,
            el("small", {}, rupiah(l.harga) + "/" + l.satuan)),
          el("button", { class: "soft", onclick: () => tambahItem(l) }, "Tambah")))
      );
    };

    function tambahItem(l) {
      const ada = state.items.find(it => it.layanan_id === l.id);
      if (ada) ada.qty += 1;
      else state.items.push({ layanan_id: l.id, nama: l.nama, satuan: l.satuan, harga: l.harga, qty: 1 });
      gambar();
    }

    // --- bagian item ---
    const itemBox = state.items.length
      ? el("div", { class: "card" },
          el("h2", {}, "Item"),
          ...state.items.map((it, idx) => {
            const qty = el("input", {
              type: "number", inputmode: "decimal", min: 0.01, step: 0.5,
              value: it.qty, style: "width:5em",
              onchange: () => { it.qty = Number(qty.value) || 0; if (it.qty <= 0) state.items.splice(idx, 1); gambar(); }
            });
            return el("div", { class: "row" },
              el("div", {}, it.nama, el("small", {}, rupiah(it.harga) + "/" + it.satuan)),
              qty,
              el("div", {}, rupiah(it.harga * it.qty)),
              el("button", { class: "soft", onclick: () => { state.items.splice(idx, 1); gambar(); } }, "✕"));
          }))
      : el("div", { class: "card" }, "Belum ada item. Pilih layanan di atas.");

    // --- bagian tambahan ---
    const inPotong = el("input", { type: "number", inputmode: "numeric", min: 0, step: 1,
      value: state.potong, onchange: () => { state.potong = Number(inPotong.value) || 0; } });
    const inKet = el("input", { type: "text", maxlength: 200, value: state.keterangan,
      onchange: () => { state.keterangan = inKet.value; } });
    const inOngkir = el("input", { type: "number", inputmode: "numeric", min: 0, step: 1,
      value: state.ongkir, onchange: () => { state.ongkir = Number(inOngkir.value) || 0; gambar(); } });
    const inDiskon = el("input", { type: "number", inputmode: "numeric", min: 0, step: 1,
      value: state.diskon, onchange: () => { state.diskon = Number(inDiskon.value) || 0; gambar(); } });
    const inBayar = el("input", { type: "number", inputmode: "numeric", min: 0, step: 1,
      value: state.bayar, onchange: () => { state.bayar = Number(inBayar.value) || 0; gambar(); } });
    const pilihMetode = el("select", { onchange: () => { state.metode = pilihMetode.value; } },
      ...METODE.map(m => el("option", { value: m }, m)));
    pilihMetode.value = state.metode;

    const tambahanBox = el("div", { class: "card" },
      el("h2", {}, "Tambahan"),
      el("label", {}, "Jumlah potong"), inPotong,
      el("label", {}, "Catatan"), inKet,
      el("label", {}, "Ongkir (Rp)"), inOngkir,
      el("label", {}, "Diskon (Rp)"), inDiskon);

    // --- bagian bayar ---
    const bayarBox = el("div", { class: "card" },
      el("h2", {}, "Pembayaran"),
      el("label", {}, "Bayar sekarang (Rp)"), inBayar,
      el("label", {}, "Metode"), pilihMetode,
      el("div", { class: "row" }, el("div", {}, "Total"), el("strong", {}, rupiah(total))),
      el("div", { class: "row" }, el("div", {}, "Dibayar"), el("div", {}, rupiah(state.bayar))),
      el("div", { class: "row" }, el("div", {}, "Sisa"), el("strong", {}, rupiah(sisa))));

    const tombolSimpan = el("button", {
      onclick: aman(async () => {
        if (state.items.length === 0) return pesan("Pilih minimal 1 layanan");
        if (!state.pelanggan && !state.namaBaru) return pesan("Pilih atau tambah pelanggan dulu");

        if (state.bayar > 0 && state.metode === "tunai") await pastikanShift();

        const p = {
          kunci: state.kunci,
          items: state.items.map(it => ({ layanan_id: it.layanan_id, qty: it.qty })),
          pelanggan: state.pelanggan ? state.pelanggan.id : null,
          nama: state.pelanggan ? null : state.namaBaru?.nama,
          hp: state.pelanggan ? null : state.namaBaru?.hp,
          alamat: state.pelanggan ? null : state.namaBaru?.alamat,
          potong: state.potong,
          keterangan: state.keterangan,
          ongkir: state.ongkir,
          diskon: state.diskon,
          bayar: state.bayar,
          metode: state.metode
        };
        const h = await rpcSimpanOrder(p);
        layarSukses(h);
      })
    }, "💾 Simpan order");

    wadah.replaceChildren(
      pelangganBox,
      pilihLayanan("reguler"),
      pilihLayanan("express"),
      itemBox,
      tambahanBox,
      bayarBox,
      tombolSimpan,
      el("button", { class: "plain", onclick: aman(layarBeranda) }, "Kembali")
    );
  }

  function tampilkanOrder() {
    halaman("Order baru", akun.laundry, [wadah]);
    gambar();
  }

  // --- pilih/tambah pelanggan ---
  async function pilihPelanggan() {
    const cari = el("input", { type: "text", placeholder: "Nama atau HP", autocomplete: "off" });
    const hasilBox = el("div", {});
    const namaBaru = el("input", { type: "text", maxlength: 60, autocomplete: "off" });
    const hpBaru = el("input", { type: "text", inputmode: "tel", maxlength: 20, autocomplete: "off" });
    const alamatBaru = el("input", { type: "text", maxlength: 200, autocomplete: "off" });

    async function cariPelanggan() {
      const q = cari.value.replace(/[,()%*"\\]/g, "").trim();
      if (!q) return hasilBox.replaceChildren(el("div", {}, "Ketik nama atau HP"));
      const { data, error } = await sb.from("pelanggan")
        .select("id,nama,hp,alamat")
        .eq("aktif", true)
        .or(`nama.ilike.%${q}%,hp.ilike.%${q}%`)
        .limit(20);
      if (error) throw error;
      hasilBox.replaceChildren(
        data.length === 0
          ? el("div", {}, "Tidak ditemukan. Tambah di bawah.")
          : el("div", {}, ...data.map(p => el("button", {
              class: "soft",
              onclick: () => { state.pelanggan = p; state.namaBaru = null; tampilkanOrder(); }
            }, p.nama + " · " + p.hp)))
      );
    }

    halaman("Pilih pelanggan", "Cari yang lama atau tambah baru", [
      el("div", { class: "card" },
        el("label", {}, "Cari"), cari,
        el("button", { class: "soft", onclick: aman(cariPelanggan) }, "Cari"),
        hasilBox),
      el("form", { class: "card", onsubmit: aman(async ev => {
        ev.preventDefault();
        const nama = namaBaru.value.trim();
        const hp = hpBaru.value.trim();
        if (!nama || !hp) return pesan("Nama dan HP wajib diisi");
        state.namaBaru = { nama, hp, alamat: alamatBaru.value.trim() || null };
        state.pelanggan = null;
        tampilkanOrder();
      }) },
        el("h2", {}, "Tambah pelanggan baru"),
        el("label", {}, "Nama"), namaBaru,
        el("label", {}, "HP"), hpBaru,
        el("label", {}, "Alamat (opsional)"), alamatBaru,
        el("button", { type: "submit" }, "Pakai pelanggan ini")),
      el("button", { class: "plain", onclick: tampilkanOrder }, "Kembali")
    ]);
  }

  tampilkanOrder();
}

// ============================================================
// LAYAR SUKSES
// ============================================================

function layarSukses(h) {
  halaman("Order tersimpan", "No. nota " + (h.no_nota || "-"), [
    el("div", { class: "card" },
      el("div", { class: "row" }, el("div", {}, "Total"), el("strong", {}, rupiah(h.total))),
      el("div", { class: "row" }, el("div", {}, "Dibayar"), el("div", {}, rupiah(h.dibayar))),
      el("div", { class: "row" }, el("div", {}, "Sisa"), el("strong", {}, rupiah(h.sisa))),
      h.tgl_janji ? el("div", { class: "row" }, el("div", {}, "Janji selesai"), el("div", {}, new Date(h.tgl_janji).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }))) : false
    ),
    el("button", { onclick: aman(layarOrderBaru) }, "Order baru lagi"),
    el("button", { class: "soft", onclick: aman(layarDaftarOrder) }, "Lihat daftar order"),
    el("button", { class: "plain", onclick: aman(layarBeranda) }, "Kembali ke beranda")
  ]);
}

// ============================================================
// LAYAR DAFTAR ORDER
// ============================================================

async function layarDaftarOrder() {
  const filterStatus = el("select", {},
    el("option", { value: "" }, "Semua status"),
    ...STATUS_ORDER.map(s => el("option", { value: s }, s)));
  const filterBayar = el("select", {},
    el("option", { value: "" }, "Semua bayar"),
    ...["LUNAS", "DP", "BELUM BAYAR", "BATAL"].map(s => el("option", { value: s }, s)));
  const cari = el("input", { type: "text", placeholder: "Cari no. nota", autocomplete: "off" });
  const listBox = el("div", {});

  async function muat() {
    let q = sb.from("v_order_summary").select("*").order("tgl_masuk", { ascending: false }).limit(50);
    if (filterStatus.value) q = q.eq("status", filterStatus.value);
    if (filterBayar.value) q = q.eq("status_bayar", filterBayar.value);
    if (cari.value.trim()) q = q.ilike("no_nota", "%" + cari.value.trim() + "%");
    const { data, error } = await q;
    if (error) throw error;

    listBox.replaceChildren(
      data.length === 0
        ? el("div", { class: "card" }, "Tidak ada order.")
        : el("div", { class: "card" },
            ...data.map(o => el("div", { class: "row" },
              el("div", {},
                el("strong", {}, o.no_nota || "-"),
                el("small", {}, (o.status || "") + " · " + (o.status_bayar || ""))),
              el("div", {}, rupiah(o.total)),
              el("button", { class: "soft", onclick: aman(() => layarDetailOrder(o.id)) }, "Detail"))))
    );
  }

  halaman("Daftar order", akun.laundry, [
    el("div", { class: "card" },
      el("label", {}, "Status"), filterStatus,
      el("label", {}, "Status bayar"), filterBayar,
      el("label", {}, "Cari"), cari,
      el("button", { class: "soft", onclick: aman(muat) }, "Terapkan")),
    listBox,
    el("button", { class: "plain", onclick: aman(layarBeranda) }, "Kembali")
  ]);
  await muat();
}

async function ubahStatus(id, isi) {
  const { error } = await sb.from("order").update(isi).eq("id", id);
  if (error) throw error;
}

// ============================================================
// LAYAR DETAIL ORDER
// ============================================================

async function layarDetailOrder(id) {
  const { data: o, error } = await sb.from("v_order_summary").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!o) return pesan("Order tidak ditemukan");

  const aksi = [];

  // transisi status
  const boleh = TRANSISI_VALID[o.status] || [];
  if (boleh.includes("proses")) aksi.push(el("button", { onclick: aman(async () => {
    await ubahStatus(o.id, { status: "proses" });
    await layarDetailOrder(o.id);
  }) }, "Mulai proses"));
  if (boleh.includes("selesai")) aksi.push(el("button", { onclick: aman(async () => {
    await ubahStatus(o.id, { status: "selesai" });
    await layarDetailOrder(o.id);
  }) }, "Tandai selesai"));
  if (boleh.includes("diambil")) aksi.push(el("button", { onclick: aman(async () => {
    await ubahStatus(o.id, { status: "diambil" });
    await layarDetailOrder(o.id);
  }) }, "Tandai diambil"));
  if (boleh.includes("batal")) aksi.push(el("button", { class: "soft", onclick: aman(async () => {
    const alasan = prompt("Alasan batal?");
    if (!alasan || !alasan.trim()) return pesan("Alasan batal wajib diisi");
    await ubahStatus(o.id, { status: "batal", alasan_batal: alasan.trim() });
    await layarDetailOrder(o.id);
  }) }, "Batalkan order"));

  // pelunasan
  if (o.status !== "batal" && o.sisa > 0) {
    aksi.push(el("button", { onclick: aman(() => layarPelunasan(o)) }, "💵 Pelunasan"));
  }

  halaman("Detail order", o.no_nota || "-", [
    el("div", { class: "card" },
      el("div", { class: "row" }, el("div", {}, "Status"), el("strong", {}, o.status || "-")),
      el("div", { class: "row" }, el("div", {}, "Status bayar"), el("strong", {}, o.status_bayar || "-")),
      el("div", { class: "row" }, el("div", {}, "Total"), el("strong", {}, rupiah(o.total))),
      el("div", { class: "row" }, el("div", {}, "Dibayar"), el("div", {}, rupiah(o.dibayar))),
      el("div", { class: "row" }, el("div", {}, "Sisa"), el("strong", {}, rupiah(o.sisa))),
      o.keterangan ? el("div", { class: "row" }, el("div", {}, "Catatan"), el("div", {}, o.keterangan)) : false,
      o.alasan_batal ? el("div", { class: "row" }, el("div", {}, "Alasan batal"), el("div", {}, o.alasan_batal)) : false
    ),
    ...aksi,
    el("button", { class: "plain", onclick: aman(layarDaftarOrder) }, "Kembali")
  ]);
}

// ============================================================
// LAYAR PELUNASAN
// ============================================================

function layarPelunasan(o) {
  const kunci = buatKunci();
  const jumlah = el("input", { type: "number", inputmode: "numeric", min: 1, step: 1, value: o.sisa, required: true });
  const metode = el("select", {}, ...METODE.map(m => el("option", { value: m }, m)));

  halaman("Pelunasan", o.no_nota || "-", [
    el("form", { class: "card", onsubmit: aman(async ev => {
      ev.preventDefault();
      const j = Number(jumlah.value);
      if (!j || j <= 0) return pesan("Jumlah harus > 0");
      if (metode.value === "tunai") await pastikanShift();
      const h = await rpcBayarOrder({ kunci, order: o.id, jumlah: j, metode: metode.value });
      pesan("Pembayaran tersimpan", true);
      layarSukses(h);
    }) },
      el("div", { class: "row" }, el("div", {}, "Sisa"), el("strong", {}, rupiah(o.sisa))),
      el("label", {}, "Jumlah bayar (Rp)"), jumlah,
      el("label", {}, "Metode"), metode,
      el("button", { type: "submit" }, "Simpan pembayaran")),
    el("button", { class: "plain", onclick: aman(() => layarDetailOrder(o.id)) }, "Kembali")
  ]);
}