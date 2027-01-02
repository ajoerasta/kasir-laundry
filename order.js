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
    p_metode: p.metode || "tunai",
    ...(p.waktu && { p_waktu: p.waktu })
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
    el("button", { onclick: aman(async () => { await rpc("keluar_staf"); await layarNama(); }) }, "Ganti orang")
  ]);
}

// ============================================================
// LAYAR ORDER BARU (isi) -> PERIKSA & BAYAR -> SUKSES
// ============================================================

document.head.append(el("style", {}, `
.tab{display:flex;gap:6px;background:#e0e7ff;padding:5px;border-radius:16px;margin-bottom:12px}
.tab button,.pil button{margin:0;padding:11px 6px;background:none;color:#3730a3}
.tab button.on{background:#4f46e5;color:#fff}
.tab button.on.ex{background:#f59e0b}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px}
.tile{background:#fff;border:2.5px solid transparent;border-radius:18px;padding:12px 8px;text-align:center;box-shadow:0 6px 18px #312e8114}
.tile.on{border-color:#4f46e5;background:#eef2ff}
.tile .ik{font-size:30px;display:block}
.tile b{display:block;font-size:14px;margin-top:4px}
.tile small{color:#64748b}
.step{display:flex;align-items:center;gap:4px;margin-top:8px}
.step button{width:38px;flex:none;margin:0;padding:7px 0;font-size:18px}
.step .isi{flex:1;min-width:0;display:flex;align-items:center;justify-content:center;gap:3px;margin:0;background:#fff;border-radius:10px;padding:8px 2px}
.step input[type=number]{width:3.2em;min-width:0;padding:0;text-align:right;font:700 17px system-ui,sans-serif;border:0;background:none;color:#1e1b4b;-moz-appearance:textfield;appearance:textfield}
.step input::-webkit-inner-spin-button{-webkit-appearance:none}
.step .isi span{font-size:14px;font-weight:700;color:#4f46e5}
.pil{display:flex;gap:8px}
.pil button{border:2px solid #c7d2fe;border-radius:14px}
.pil button.on{background:#4f46e5;border-color:#4f46e5;color:#fff}
.bawah{position:sticky;bottom:10px;display:flex;align-items:center;gap:12px;background:#1e1b4b;color:#fff;border-radius:20px;padding:12px 12px 12px 18px;box-shadow:0 10px 24px #1e1b4b55}
.bawah div{flex:1}.bawah b{display:block;font-size:21px}
.bawah button{width:auto;margin:0;padding:13px 22px;background:#fbbf24;color:#1e1b4b}
.info{background:#fef3c7;border-radius:12px;padding:10px 12px;margin-top:10px;font-size:14px}
.besar{font-size:52px;text-align:center}
#msg{bottom:96px}
.lapis{position:fixed;inset:0;z-index:40;background:#1e1b4b88;display:flex;align-items:flex-end}
.lembar{background:#fff;width:100%;height:85%;border-radius:24px 24px 0 0;padding:16px;display:flex;flex-direction:column;gap:8px;box-sizing:border-box}
.lembar>*{flex:none;margin:0}.lembar>.gulung{flex:1;overflow-y:auto}
#app .gulung button.orang{display:block;width:100%;text-align:left;background:none;color:#1e1b4b;border:0;border-bottom:1px solid #e0e7ff;border-radius:0;padding:12px 4px;margin:0;box-shadow:none}
.gulung small{display:block;color:#64748b;font-weight:400}
`));

const IKON = [
  [/sepatu/i, '<path d="M3 17v-7l4 1c1 2 3 3 5 2l3 3 4 1c2 .5 2 3 0 3H3z"/>'],
  [/boneka/i, '<circle cx="12" cy="13" r="7"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="6.5" r="2.5"/><path d="M10 12h.01M14 12h.01M10 16c1 1 3 1 4 0"/>'],
  [/bed|sprei|selimut/i, '<path d="M3 18V6M3 14h18v4M21 14v-2a3 3 0 0 0-3-3h-7v5"/><circle cx="7" cy="11" r="1.5"/>'],
  [/karpet/i, '<rect x="4" y="5" width="16" height="14" rx="1"/><path d="M8 5v14M16 5v14M4 2v3M12 2v3M20 2v3M4 19v3M12 19v3M20 19v3"/>'],
  [/cuci.*setrika/i, '<path d="M8 4l-5 3 2 4 2-1v10h10V10l2 1 2-4-5-3c-1 3-7 3-8 0z"/>'],
  [/setrika/i, '<path d="M3 17h18v-3a7 7 0 0 0-7-7H8M3 17c0-4 3-6 7-6h11"/>'],
  [/./, '<path d="M4 9h16l-2 11H6zM8 9l3-5M16 9l-3-5M9 13v3M15 13v3"/>']
];
function ikon(nama) {
  const s = el("span", { class: "ik" });
  s.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + IKON.find(([r]) => r.test(nama))[1] + "</svg>";
  return s;
}

// ikon garis kecil
function lukis(d) {
  const s = el("span", { class: "lukis" });
  s.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + "</svg>";
  return s;
}
const L = {
  kembali: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  orang: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-4 3-6 7-6s7 2 7 6"/>',
  cari: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
  tunai: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
  transfer: '<path d="M4 10l8-5 8 5zM6 10v7M12 10v7M18 10v7M4 20h16"/>',
  qris: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 18v2"/>',
  centang: '<path d="M5 12.5l4.5 4.5L19 7.5"/>'
};
// panah di judul; teks tersembunyi dipakai tombol back HP
function panahKembali(nama, aksi) {
  const h = document.querySelector("#app header");
  h.classList.add("batang");
  h.prepend(el("button", { class: "panah", "aria-label": "Kembali", onclick: aman(aksi) }, lukis(L.kembali), el("span", { class: "sembunyi" }, nama)));
}
const bulatHuruf = nama => el("span", { class: "huruf" }, (nama.trim()[0] || "?").toUpperCase());

// daftar pelanggan melayang: kolom cari di atas, nama-nama di bawahnya
function popupPelanggan(pilih, baru) {
  let semua = pelangganSimpan();
  const cari = el("input", { type: "text", placeholder: "Cari nama / no. HP", autocomplete: "off" });
  const daftar = el("div", { class: "gulung" });
  const tutup = () => lapis.remove();
  function gambar() {
    const k = cari.value.trim().toLowerCase();
    const cocok = semua.filter(p => p.nama.toLowerCase().includes(k) || p.hp.includes(k))
      .sort((a, b) => a.nama.localeCompare(b.nama));
    daftar.replaceChildren(...cocok.slice(0, 100).map(p =>
      el("button", { class: "orang", onclick: () => { tutup(); pilih(p); } }, bulatHuruf(p.nama),
        el("span", {}, el("b", {}, p.nama), el("small", {}, p.hp)))));
    if (!cocok.length) daftar.append(el("div", { class: "info" }, "Belum terdaftar."));
    if (cocok.length > 100) daftar.append(el("div", { class: "info" }, "Ketik nama untuk mempersempit."));
  }
  cari.oninput = gambar;
  const lapis = el("div", { class: "lapis", onclick: e => { if (e.target === lapis) tutup(); } },
    el("div", { class: "lembar" }, cari, daftar,
      el("div", { class: "dua" },
        el("button", { class: "plain", onclick: tutup }, "Kembali"),
        el("button", { onclick: () => { tutup(); baru(cari.value.trim()); } }, "+ Pelanggan baru"))));
  document.querySelector("#app main").append(lapis);
  gambar();
  muatPelanggan().then(data => { semua = data; gambar(); });
}

async function layarOrderBaru() {
  const layanan = await muatLayanan();

  const s = { kunci: buatKunci(), plg: null, baru: false, nama: "", hp: "", alamat: "",
    paket: "reguler", qty: {}, potong: 0, ket: "", ongkir: 0, diskon: 0,
    cara: "penuh", dp: 0, metode: "tunai", terima: 0, promo: await ambilPromo() };
  const dipilih = () => layanan.filter(l => s.qty[l.id] > 0);
  const subtotal = () => dipilih().reduce((a, l) => a + Math.round(l.harga * s.qty[l.id]), 0);
  const potongan = () => potonganPromo(dipilih(), s.qty, s.promo);
  const total = () => Math.max(subtotal() - Math.min(s.diskon + potongan().jumlah, subtotal()) + s.ongkir, 0);
  const hpBersih = () => s.hp.replace(/\D/g, "").replace(/^62/, "0");

  // ---------- layar 1: isi order ----------
  function layarIsi() {
    const kotakPlg = el("div", { class: "card kotak-plg" });
    const tab = el("div", { class: "tab" });
    const grid = el("div", { class: "grid" });
    const jml = el("span", {}), tot = el("b", {});
    const hitung = () => {
      jml.textContent = dipilih().map(l => s.qty[l.id] + " " + l.satuan).join(" + ") || "Belum ada layanan";
      const p = potongan();
      if (p.jumlah) jml.textContent += " · " + p.label + " -" + rupiah(p.jumlah);
      tot.textContent = rupiah(total());
    };
    const isian = (attr, kunci, angka) => {
      const i = el("input", { ...attr, value: s[kunci] || "" });
      i.oninput = () => { s[kunci] = angka ? Math.max(Math.round(Number(i.value)) || 0, 0) : i.value; hitung(); };
      return i;
    };

    function gambarPelanggan() {
      if (s.plg) {
        return kotakPlg.replaceChildren(el("div", { class: "row", style: "border:0;padding:0" },
          bulatHuruf(s.plg.nama), el("div", {}, el("b", {}, s.plg.nama), el("small", {}, s.plg.hp)),
          el("button", { class: "soft", onclick: () => { s.plg = null; gambarPelanggan(); } }, "Ganti")));
      }
      if (s.baru) {
        return kotakPlg.replaceChildren(el("h2", {}, "Pelanggan baru"),
          el("label", {}, "Nama"), isian({ type: "text", maxlength: 60, autocomplete: "off" }, "nama"),
          el("label", {}, "No. HP"), isian({ type: "text", inputmode: "tel", maxlength: 20, autocomplete: "off" }, "hp"),
          el("label", {}, "Alamat (kalau diantar)"), isian({ type: "text", maxlength: 200, autocomplete: "off" }, "alamat"),
          el("button", { class: "plain", onclick: () => { s.baru = false; s.nama = s.hp = s.alamat = ""; gambarPelanggan(); } }, "Batal, cari yang lama"));
      }
      const baru = q => {
        s.baru = true;
        if (/^[+0-9 -]+$/.test(q)) s.hp = q; else s.nama = q;
        gambarPelanggan();
      };
      kotakPlg.replaceChildren(el("div", { class: "pilih-plg" },
        el("button", { class: "buka", onclick: () => popupPelanggan(p => { s.plg = p; gambarPelanggan(); }, baru) },
          lukis(L.cari), "Pilih pelanggan"),
        el("button", { class: "soft", onclick: () => baru("") }, "+ Baru")));
    }

    function ubah(l, nilai) {
      const n = l.satuan === "pcs" ? Math.round(nilai) : Math.round(nilai * 100) / 100;
      if (n > 0) s.qty[l.id] = n; else delete s.qty[l.id];
      gambarLayanan();
    }
    function gambarLayanan() {
      tab.replaceChildren(...[["reguler", "Reguler"], ["express", "⚡ Express"]].map(([v, t]) => {
        const n = dipilih().filter(l => l.paket === v).length;
        return el("button", { class: s.paket === v ? "on" + (v === "express" ? " ex" : "") : "",
          onclick: () => { s.paket = v; gambarLayanan(); } }, t + (n ? " (" + n + ")" : ""));
      }));
      grid.replaceChildren(...layanan.filter(l => l.paket === s.paket).map(l => {
        const q = s.qty[l.id] || 0, langkah = l.satuan === "kg" ? 0.5 : 1;
        const angka = el("input", { type: "number", inputmode: "decimal", step: "any", value: q });
        angka.onchange = () => ubah(l, Number(angka.value) || 0);
        return el("div", { class: "tile" + (q ? " on" : ""), onclick: () => { if (!q) ubah(l, 1); } },
          ikon(l.nama), el("b", {}, l.nama),
          el("small", {}, rupiah(l.harga) + "/" + l.satuan),
          q > 0 && el("div", { class: "step" },
            el("button", { class: "soft", onclick: () => ubah(l, q - langkah) }, "−"),
            el("label", { class: "isi", onclick: () => angka.focus() }, angka, el("span", {}, l.satuan)),
            el("button", { onclick: () => ubah(l, q + langkah) }, "+")));
      }));
      hitung();
    }

    halaman("Order baru", akun.laundry, [
      kotakPlg, tab, grid,
      el("div", { class: "card" },
        el("label", {}, "Jumlah potong (wajib untuk kiloan)"), isian({ type: "number", inputmode: "numeric", min: 0 }, "potong", true),
        el("label", {}, "Noda / robek"), isian({ type: "text", maxlength: 200, placeholder: "cth: noda tinta di kemeja" }, "ket"),
        el("label", {}, "Ongkir (Rp)"), isian({ type: "number", inputmode: "numeric", min: 0 }, "ongkir", true),
        modeOwner && el("label", {}, "Diskon (Rp)"),
        modeOwner && isian({ type: "number", inputmode: "numeric", min: 0 }, "diskon", true)),
      el("div", { class: "bawah" }, el("div", {}, jml, tot),
        el("button", { onclick: aman(async () => {
          if (!s.plg && !s.baru) return pesan("Pilih pelanggan dulu");
          if (s.baru && !s.nama.trim()) return pesan("Nama pelanggan belum diisi");
          if (s.baru && !/^08\d{8,11}$/.test(hpBersih())) return pesan("No. HP harus 10-13 angka, diawali 08");
          if (s.baru && !navigator.onLine && hpTerdaftar(hpBersih())) return pesan("No. HP sudah terdaftar, cari pelanggannya");
          if (!dipilih().length) return pesan("Pilih minimal satu layanan");
          if (dipilih().some(l => l.satuan === "kg") && !(s.potong > 0)) return pesan("Isi jumlah potong dulu");
          // aturan terbaru sebelum bayar; kalau tidak ada koneksi pakai yang terakhir
          s.promo = await batasWaktu(ambilPromo(), 5000).catch(() => null) || s.promo;
          layarBayar();
        }) }, "Lanjut ›"))
    ]);
    panahKembali("Batal", async () => {
      if (dipilih().length && !confirm("Buang order yang belum disimpan?")) return;
      await layarBeranda();
    });
    gambarPelanggan();
    gambarLayanan();
  }

  // ---------- layar 2: periksa & bayar ----------
  function layarBayar() {
    const t = total();
    const kotak = el("div", { class: "card" });
    const pil = (kunci, opsi, kelas) => el("div", { class: "pil " + (kelas || "") }, ...opsi.map(([v, teks, gbr]) =>
      el("button", { class: s[kunci] === v ? "on" : "", onclick: () => { s[kunci] = v; s.terima = 0; gambar(); } }, gbr && lukis(gbr), teks)));
    const jumlahBayar = () => s.cara === "penuh" ? t : s.cara === "dp" ? s.dp : 0;

    function gambar() {
      const kembali = el("b", { class: "kembalian" });
      const hitung = () => {
        const k = s.terima - jumlahBayar();
        kembali.textContent = !s.terima ? "" : k >= 0 ? "Kembalian " + rupiah(k) : "Uang kurang " + rupiah(-k);
      };
      const angka = kunci => {
        const i = el("input", { type: "number", inputmode: "numeric", min: 0, value: s[kunci] || "" });
        i.oninput = () => { s[kunci] = Math.max(Math.round(Number(i.value)) || 0, 0); hitung(); };
        return i;
      };
      const bayar = s.cara !== "nanti";
      kotak.replaceChildren(...[
        el("h2", {}, "Pembayaran"),
        pil("cara", [["penuh", "Penuh"], ["dp", "DP"], ["nanti", "Nanti"]]),
        s.cara === "dp" && el("label", {}, "Jumlah DP (Rp)"),
        s.cara === "dp" && angka("dp"),
        s.cara === "dp" && el("button", { class: "soft", onclick: () => { s.dp = Math.round(t / 2); gambar(); } }, "DP 50% · " + rupiah(Math.round(t / 2))),
        bayar && el("label", {}, "Metode"),
        bayar && pil("metode", [["tunai", "Cash", L.tunai], ["transfer", "Transfer", L.transfer], ["qris", "QRIS", L.qris]], "kotak"),
        bayar && s.metode === "tunai" && el("label", {}, "Uang diterima (Rp)"),
        bayar && s.metode === "tunai" && angka("terima"),
        bayar && s.metode === "tunai" && kembali,
        bayar && el("div", { class: "info" }, {
          tunai: "Pastikan uang diterima dan kembalian sesuai.",
          transfer: "Cek mutasi rekening, pastikan dana sudah masuk.",
          qris: "Cek notifikasi QRIS, pastikan pembayaran sudah tercatat."
        }[s.metode])
      ].filter(Boolean));
      hitung();
    }

    const baris = (kiri, kanan, kecil) => el("div", { class: "row" },
      el("div", {}, kiri, kecil && el("small", {}, kecil)), el("b", {}, kanan));

    halaman("Periksa & bayar", "Cek dulu sebelum disimpan", [
      el("div", { class: "card" },
        el("div", { class: "siapa" }, bulatHuruf(s.plg ? s.plg.nama : s.nama), el("h2", {}, s.plg ? s.plg.nama : s.nama),
          el("button", { class: "soft kecil", onclick: layarIsi }, "Ubah")),
        ...dipilih().map(l => baris(l.nama + (l.paket === "express" ? " ⚡" : ""),
          rupiah(Math.round(l.harga * s.qty[l.id])), s.qty[l.id] + " " + l.satuan + " × " + rupiah(l.harga))),
        s.ongkir > 0 && baris("Ongkir", rupiah(s.ongkir)),
        potongan().jumlah > 0 && baris(potongan().label, "-" + rupiah(potongan().jumlah)),
        s.diskon > 0 && baris("Diskon owner", "-" + rupiah(s.diskon)),
        (s.potong > 0 || s.ket) && el("div", { class: "info" },
          [s.potong > 0 ? s.potong + " potong" : "", s.ket].filter(Boolean).join(" · ")),
        el("div", { class: "total" }, el("span", {}, "Total"), el("b", {}, rupiah(t)))),
      kotak,
      el("div", { class: "bawah satu" }, el("button", { onclick: aman(async () => {
        const n = jumlahBayar();
        if (s.cara === "dp" && (n <= 0 || n >= t)) return pesan("DP harus lebih dari 0 dan kurang dari total");
        const tunai = n > 0 && s.metode === "tunai";
        if (tunai && s.terima && s.terima < n) return pesan("Uang diterima kurang");
        const h = await simpanAman({ jenis: "order", nama: s.plg ? s.plg.nama : s.nama.trim(), total: t, bayar: n,
          metode: s.metode, kembalian: tunai && s.terima ? s.terima - n : null, rincian: [...dipilih().map(l => s.qty[l.id] + " " + l.satuan + " " + l.nama),
            s.potong > 0 ? s.potong + " potong" : "", s.ket.trim()].filter(Boolean),
          p: { kunci: s.kunci, items: dipilih().map(l => ({ layanan_id: l.id, qty: s.qty[l.id] })),
            pelanggan: s.plg?.id, nama: s.plg ? null : s.nama.trim(), hp: s.plg ? null : hpBersih(),
            alamat: s.plg ? null : s.alamat.trim(), potong: s.potong, keterangan: s.ket.trim(),
            ongkir: s.ongkir, diskon: s.diskon, bayar: n, metode: s.metode } });
        if (h) layarSukses(h, tunai && s.terima ? s.terima - n : null);
      }) }, "Konfirmasi & simpan"))
    ]);
    panahKembali("Ubah data", layarIsi);
    gambar();
  }

  layarIsi();
}

function layarSukses(h, kembalian) {
  const baris = (a, b) => el("div", { class: "row" }, el("div", {}, a), el("b", {}, b));
  halaman("Tersimpan", "No. nota " + (h.no_nota || "-"), [
    el("div", { class: "card" },
      el("div", { class: "lingkar" }, lukis(L.centang)),
      el("h2", { class: "tengah" }, "Order tersimpan"),
      baris("Total", rupiah(h.total)),
      baris("Dibayar", rupiah(h.dibayar)),
      baris("Sisa", rupiah(h.sisa)),
      kembalian != null && baris("Kembalian", rupiah(kembalian)),
      h.tgl_janji && baris("Janji selesai", new Date(h.tgl_janji).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }))),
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
      const h = await simpanAman({ jenis: "lunas", nama: o.nama_pelanggan || o.no_nota, total: o.sisa, bayar: j,
        metode: metode.value, rincian: ["Pelunasan nota " + o.no_nota],
        p: { kunci, order: o.id, jumlah: j, metode: metode.value } });
      if (!h) return;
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