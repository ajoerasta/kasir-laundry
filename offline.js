"use strict";
// Pengaman saat internet putus. Order dicatat di HP SEBELUM dikirim, baru dihapus kalau server sudah menerima.
// Kirim ulang aman karena server mengenali kunci yang sama (tidak jadi dobel).

const KUNCI_DRAF = "tertunda";
const semuaDraf = () => { try { return JSON.parse(localStorage.getItem(KUNCI_DRAF)) || []; } catch { return []; } };
const tulisDraf = d => localStorage.setItem(KUNCI_DRAF, JSON.stringify(d));
const pasangDraf = d => tulisDraf([...semuaDraf().filter(x => x.kunci !== d.kunci), d]);
const hapusDraf = d => tulisDraf(semuaDraf().filter(x => x.kunci !== d.kunci));
const drafTertunda = () => semuaDraf().filter(d => d.laundry_id === akun?.laundry_id && !d.batal);

// hanya penolakan jelas dari database yang dianggap "pasti tidak tersimpan"
const ditolakServer = e => /^(P0001|22\w{3}|23\w{3}|42501)$/.test(e?.code || "");
const batasWaktu = (janji, ms = 20000) => Promise.race([janji,
  new Promise((_, gagal) => setTimeout(() => gagal(new Error("waktu habis")), ms))]);

const kirimDraf = d => d.jenis === "lunas" ? rpcBayarOrder(d.p) : rpcSimpanOrder(d.p);

// Saat kirim ulang: pelanggan baru ini mungkin sudah terdaftar lewat order tertunda lain.
// Hanya disambungkan kalau nomor HP DAN namanya sama.
async function kirimLagi(d) {
  try { return await kirimDraf(d); }
  catch (e) {
    if (!/nomor HP sudah terdaftar/i.test(e.message)) throw e;
    const { data } = await sb.from("pelanggan").select("id,nama").eq("hp", d.p.hp).maybeSingle();
    if (!data || data.nama.toLowerCase() !== d.p.nama.toLowerCase()) throw e;
    d.p = { ...d.p, pelanggan: data.id, nama: null, hp: null, alamat: null };
    pasangDraf(d);
    return kirimDraf(d);
  }
}

// dipanggil dari layar bayar & pelunasan. Hasil null = belum tersimpan (layar tertunda sudah dibuka).
async function simpanAman(isi) {
  const d = { ...isi, kunci: isi.p.kunci, laundry_id: akun.laundry_id,
    staf: { id: staf.id, nama: staf.nama }, waktu: new Date().toISOString() };
  pasangDraf(d);
  const gantung = () => { layarTertunda(); pesan("Belum tersimpan: koneksi bermasalah"); return null; };
  if (d.metode === "tunai" && d.bayar > 0) {
    let s;
    try { s = await batasWaktu(shiftTerbuka()); } catch { return gantung(); }
    if (!s) try { await mintaModalAwal(); } catch (e) { hapusDraf(d); throw e; }
  }
  try {
    const h = await batasWaktu(kirimDraf(d));
    hapusDraf(d);
    return h;
  } catch (e) {
    if (!ditolakServer(e)) return gantung();
    hapusDraf(d);
    throw e;
  }
}

async function kirimUlang(d) {
  try {
    if (d.metode === "tunai" && d.bayar > 0 && !await batasWaktu(shiftTerbuka())) await mintaModalAwal();
    const h = await batasWaktu(kirimLagi(d));
    hapusDraf(d);
    layarSukses(h);
    if (d.jenis === "order" && h.total !== d.total)
      alert("Total di server " + rupiah(h.total) + ", sebelumnya " + rupiah(d.total) + ". Cek dengan pelanggan.");
    else pesan("Sudah tersimpan", true);
  } catch (e) {
    pesan(ditolakServer(e) ? "Ditolak server: " + e.message : "Masih belum tersambung, coba lagi nanti");
  }
}

async function kirimCatatanBatal() {
  for (const d of semuaDraf().filter(x => x.batal && x.laundry_id === akun?.laundry_id)) {
    try {
      const h = await rpc("catat_draft_batal", { p_kunci: d.kunci, p_jenis: d.jenis, p_nama: d.nama,
        p_total: d.total, p_bayar: d.bayar, p_metode: d.metode, p_alasan: d.batal.alasan,
        p_dibuat: d.waktu, p_staf: d.batal.staf });
      hapusDraf(d);
      if (h === "tersimpan") alert("Order " + d.nama + " ternyata SUDAH tercatat di server. Cek daftar order.");
    } catch { return; }   // dicoba lagi nanti
  }
}

async function batalkanDraf(d) {
  const alasan = prompt("Alasan membatalkan?" + (d.bayar > 0 ? " Uang " + rupiah(d.bayar) + " sudah diterima." : ""));
  if (!alasan || !alasan.trim()) return pesan("Alasan wajib diisi");
  pasangDraf({ ...d, batal: { alasan: alasan.trim(), staf: staf.id } });
  await kirimCatatanBatal();
  layarTertunda();
}

function layarBukti(d) {
  const jam = new Date(d.waktu).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
  const isi = [akun.laundry, "BUKTI TITIP SEMENTARA", "Nama: " + d.nama, "Waktu: " + jam, "Kasir: " + d.staf.nama,
    ...d.rincian, "Total: " + rupiah(d.total), "Dibayar: " + rupiah(d.bayar) + (d.bayar ? " (" + NAMA_METODE[d.metode] + ")" : ""),
    "Kode: " + d.kunci.slice(0, 8).toUpperCase(), "Bukan nota resmi. Nota menyusul setelah tercatat di sistem."];
  halaman("Bukti titip", "Cetak atau minta pelanggan foto layar ini", [
    el("div", { class: "card" }, ...isi.map(t => el("div", {}, t))),
    el("button", { onclick: aman(() => cetak(isi.flatMap(t => potong(t).map(x => ({ t: x, tengah: true }))))) }, "🖨️ Cetak"),
    el("button", { class: "plain", onclick: () => layarTertunda() }, "Kembali")
  ]);
}

function layarTertunda() {
  const daftar = drafTertunda();
  halaman("Belum tersimpan", "Jangan hapus data browser di HP ini", [
    el("div", { class: "info" }, "Saat internet sudah ada, tekan Kirim sekarang. Aman diulang, tidak jadi dobel."),
    daftar.length ? false : el("div", { class: "card" }, "Tidak ada yang tertunda."),
    ...daftar.map(d => el("div", { class: "card" },
      el("h2", {}, (d.jenis === "lunas" ? "Pelunasan · " : "") + d.nama),
      el("div", {}, new Date(d.waktu).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" }) + " · " + d.staf.nama),
      ...d.rincian.map(t => el("div", {}, t)),
      barisNilai("Total", rupiah(d.total)), barisNilai("Sudah dibayar", rupiah(d.bayar)),
      el("button", { onclick: aman(() => kirimUlang(d)) }, "📤 Kirim sekarang"),
      el("button", { class: "soft", onclick: () => layarBukti(d) }, "🧾 Bukti titip sementara"),
      el("button", { class: "plain", onclick: aman(() => batalkanDraf(d)) }, "Batalkan order tertunda"))),
    el("button", { class: "plain", onclick: () => layarBeranda() }, "Kembali ke beranda")
  ]);
}

// ---------- peringatan ----------
const pitaPutus = el("div", { class: "putus", role: "status" },
  "📡 Perangkat tidak terhubung ke internet. Jangan tutup halaman ini.");
const cekSambungan = () => { pitaPutus.hidden = navigator.onLine; };
document.body.prepend(pitaPutus);
cekSambungan();
addEventListener("offline", cekSambungan);
addEventListener("online", () => {
  cekSambungan();
  kirimCatatanBatal();
  if (drafTertunda().length) pesan("Internet tersambung. Ada order yang perlu dikirim.", true);
});

const berandaSebelumDraf = layarBeranda;
layarBeranda = function () {
  berandaSebelumDraf();
  kirimCatatanBatal();
  const n = drafTertunda().length;
  if (n) document.querySelector("#app main").prepend(
    el("button", { class: "bahaya", onclick: () => layarTertunda() }, "⚠️ " + n + " BELUM TERSIMPAN. Buka di sini"));
};

// kalau app dibuka ulang tanpa internet, ingatkan bahwa draf masih ada
const mulaiSebelumDraf = mulai;
mulai = async function () {
  await mulaiSebelumDraf();
  const judul = document.querySelector("#app h1")?.textContent;
  const n = semuaDraf().filter(d => !d.batal).length;
  if (n && /Belum tersambung|Kasir Laundry/.test(judul || "")) document.querySelector("#app main").prepend(
    el("div", { class: "info" }, n + " order belum tersimpan masih ada di HP ini. Sambungkan internet lalu masuk lagi."));
};
