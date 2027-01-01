"use strict";
// Pantauan owner: promo yang jalan, uang laci, order batal, daftar order + nota.

const jam = t => t ? new Date(t).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "jam tidak tercatat";

async function namaStaf() {
  const { data, error } = await sb.from("staf").select("id,nama");
  if (error) throw error;
  const peta = Object.fromEntries(data.map(s => [s.id, s.nama]));
  return id => peta[id] || "Owner";
}

// ---------- kartu di dashboard ----------
async function kartuPromo() {
  const p = await ambilPromo(true);
  if (!p) return false;
  const baris = ["diskon", "promo"].filter(n => p[n + "_aktif"]).map(n => {
    const status = statusAturan(p, n);
    const teks = teksPromo({ ...p, diskon_aktif: n === "diskon", promo_aktif: n === "promo" })[0];
    return el("div", { class: "row" },
      el("div", {}, teks, el("small", {}, status.teks)),
      el("button", { class: "soft", onclick: aman(async () => {
        if (!confirm("Matikan " + n + " ini?")) return;
        await cek(sb.from("laundry").update({ [n + "_aktif"]: false }).eq("id", akun.laundry_id));
        await layarOwner();
      }) }, "Matikan"));
  });
  return el("div", { class: "card" }, el("h2", {}, "Diskon & promo"),
    ...(baris.length ? baris : ["Tidak ada yang dinyalakan."]));
}

async function kartuKas() {
  const [shift, staf] = await Promise.all([
    semuaBaris(() => sb.from("shift").select("id,dibuka_pada,ditutup_pada,modal_awal,selisih")
      .order("dibuka_pada", { ascending: false }).limit(5)),
    namaStaf()
  ]);
  const buka = shift.find(s => !s.ditutup_pada), tutup = shift.find(s => s.ditutup_pada);
  const selisih = s => s.selisih === 0 ? "Pas" : (s.selisih > 0 ? "Lebih " : "Kurang ") + rupiah(Math.abs(s.selisih));
  const terakhir = tutup ? barisNilai("Shift terakhir ditutup", selisih(tutup), jam(tutup.ditutup_pada)) : false;
  if (!buka) return el("div", { class: "card" }, el("h2", {}, "Laci kasir"), "Tidak ada shift yang terbuka.", terakhir);

  const [tunai, keluar, mutasi] = await Promise.all([
    semuaBaris(() => sb.from("pembayaran").select("jumlah").eq("shift_id", buka.id).order("id")),
    semuaBaris(() => sb.from("pengeluaran").select("kategori,jumlah,catatan,staf_id,dibuat_pada")
      .eq("shift_id", buka.id).is("batal_pada", null).order("dibuat_pada")),
    semuaBaris(() => sb.from("mutasi_kas").select("jenis,jumlah,catatan,staf_id,dibuat_pada")
      .eq("shift_id", buka.id).is("batal_pada", null).order("dibuat_pada"))
  ]);
  const tambah = jumlahkan(mutasi.filter(m => m.jenis === "tambah"));
  const ambil = jumlahkan(mutasi.filter(m => m.jenis === "ambil"));
  const rinci = (judul, b) => barisNilai(judul + (b.catatan ? " · " + b.catatan : ""), rupiah(b.jumlah),
    staf(b.staf_id) + " · " + jam(b.dibuat_pada));
  return el("div", { class: "card" }, el("h2", {}, "Laci kasir"),
    barisNilai("Modal awal", rupiah(buka.modal_awal), "dibuka " + jam(buka.dibuka_pada)),
    barisNilai("Tunai masuk", rupiah(jumlahkan(tunai))),
    barisNilai("Tambahan uang", rupiah(tambah)),
    barisNilai("Pengeluaran", "−" + rupiah(jumlahkan(keluar))),
    barisNilai("Diambil owner", "−" + rupiah(ambil)),
    barisNilai("Seharusnya ada di laci", rupiah(buka.modal_awal + jumlahkan(tunai) + tambah - jumlahkan(keluar) - ambil)),
    ...keluar.map(k => rinci(KATEGORI[k.kategori] || "Pengembalian", k)),
    ...mutasi.map(m => rinci(JENIS_MUTASI[m.jenis], m)),
    terakhir);
}

async function ambilBatal(batas) {
  const { data, error } = await sb.from("order").select("id,alasan_batal,batal_staf_id,batal_pada")
    .eq("status", "batal").order("tgl_masuk", { ascending: false }).limit(batas);
  if (error) throw error;
  return data;
}

async function kartuOrderBatal() {
  const [batal, staf] = await Promise.all([ambilBatal(5), namaStaf()]);
  if (!batal.length) return el("div", { class: "card" }, el("h2", {}, "Order dibatalkan"), "Belum ada.");
  const { data, error } = await sb.from("v_order_summary").select("id,no_nota,nama_pelanggan,total,dibayar")
    .in("id", batal.map(b => b.id));
  if (error) throw error;
  return el("div", { class: "card" }, el("h2", {}, "Order dibatalkan (terbaru)"),
    ...batal.map(b => {
      const o = data.find(x => x.id === b.id) || {};
      return el("button", { class: "soft baris-order", onclick: aman(() => layarOwnerDetail(b.id)) },
        el("div", {}, (o.nama_pelanggan || "-") + " · " + rupiah(o.total || 0),
          el("small", {}, o.no_nota + " · " + staf(b.batal_staf_id) + " · " + jam(b.batal_pada)),
          el("small", {}, "Alasan: " + (b.alasan_batal || "-") + (o.dibayar > 0 ? " · sudah dibayar " + rupiah(o.dibayar) : ""))));
    }));
}

// ---------- daftar order ----------
async function layarOwnerOrder(saring = "") {
  const cari = el("input", { type: "text", placeholder: "🔍 Nama atau no. nota", autocomplete: "off" });
  const daftar = el("div", {});
  let urutan = 0, jeda;
  async function muat() {
    const n = ++urutan;
    let q = sb.from("v_order_summary").select("id,no_nota,nama_pelanggan,status,status_bayar,total")
      .order("tgl_masuk", { ascending: false }).limit(50);
    if (saring) q = q.eq("status", saring);
    const kata = cari.value.replace(/[,()%*"\\]/g, "").trim();
    if (kata) q = q.or(`no_nota.ilike.%${kata}%,nama_pelanggan.ilike.%${kata}%`);
    const { data, error } = await q;
    if (error) throw error;
    if (n !== urutan) return;
    daftar.replaceChildren(...(data.length ? data.map(o =>
      el("button", { class: "soft baris-order", onclick: aman(() => layarOwnerDetail(o.id)) },
        el("div", {}, o.nama_pelanggan, el("small", {}, o.no_nota + " · " + (TAHAP[o.status] || o.status) + " · " + o.status_bayar)),
        el("b", {}, rupiah(o.total))))
      : [el("div", { class: "card" }, "Tidak ada order.")]));
  }
  cari.oninput = () => { clearTimeout(jeda); jeda = setTimeout(aman(muat), 300); };
  const pil = el("div", { class: "pil" }, ...[["", "Semua"], ["masuk", "Antri"], ["proses", "Proses"],
    ["selesai", "Siap"], ["diambil", "Diambil"], ["batal", "Batal"]].map(([v, t]) =>
    el("button", { class: saring === v ? "on" : "", onclick: aman(() => layarOwnerOrder(v)) }, t)));
  halaman("Daftar order", akun.laundry, [pil, cari, daftar,
    el("button", { class: "plain", onclick: aman(layarOwner) }, "Kembali")], true);
  await muat();
}

// ---------- detail + nota pelanggan ----------
async function layarOwnerDetail(id) {
  const d = await dataNota(id);
  const o = d.o;
  const gambar = el("img", { class: "nota-lihat", alt: "Nota " + o.no_nota, src: (await gambarNota(d)).toDataURL("image/png") });
  const batalkan = async () => {
    const alasan = prompt("Alasan batal?");
    if (!alasan || !alasan.trim()) return pesan("Alasan batal wajib diisi");
    await cek(sb.from("order").update({ status: "batal", alasan_batal: alasan.trim() }).eq("id", id));
    const tunai = jumlahkan(d.bayar.filter(b => b.metode === "tunai"));
    let catatan = "Order dibatalkan";
    if (tunai > 0 && confirm("Order sudah dibayar tunai " + rupiah(tunai) + ". Uangnya dikembalikan dari laci sekarang?")) {
      try {
        await rpc("catat_pengeluaran", { p_kategori: "pengembalian", p_jumlah: tunai, p_catatan: "Batal " + o.no_nota });
      } catch (e) { catatan = "Order batal, tapi pengembalian BELUM tercatat: " + terjemah(e); }
    }
    await layarOwnerDetail(id);
    pesan(catatan, catatan === "Order dibatalkan");
  };
  halaman("Detail order", o.no_nota, [
    gambar,
    o.status === "batal" ? el("div", { class: "info" }, "Dibatalkan. Alasan: " + (o.alasan_batal || "-")) : false,
    ["masuk", "proses"].includes(o.status) ? el("button", { class: "soft", onclick: aman(batalkan) }, "Batalkan order") : false,
    el("button", { class: "plain", onclick: aman(() => layarOwnerOrder()) }, "Kembali")
  ], true);
}

// ---------- order tertunda yang dibatalkan di HP kasir ----------
async function kartuDrafBatal() {
  const { data, error } = await sb.from("draft_batal").select("staf_id,jenis,nama,total,bayar,alasan,dibuat_pada")
    .order("dibuat_pada", { ascending: false }).limit(5);
  if (error || !data.length) return false;
  const staf = await namaStaf();
  return el("div", { class: "card" }, el("h2", {}, "⚠️ Batal sebelum tercatat"),
    ...data.map(d => barisNilai((d.nama || "-") + (d.jenis === "lunas" ? " (pelunasan)" : ""),
      "dibayar " + rupiah(d.bayar), staf(d.staf_id) + " · " + jam(d.dibuat_pada) + " · " + d.alasan)));
}
