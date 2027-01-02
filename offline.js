"use strict";
// Mode offline. Order dicatat di HP SEBELUM dikirim, baru dihapus kalau server sudah menerima.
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

// dipanggil dari layar bayar & pelunasan. Hasil null = belum tersimpan (layar antrean/bukti sudah dibuka).
async function simpanAman(isi) {
  const d = { ...isi, kunci: isi.p.kunci, laundry_id: akun.laundry_id,
    staf: { id: staf.id, nama: staf.nama }, waktu: new Date().toISOString() };
  pasangDraf(d);
  // tanpa internet: langsung masuk antrean, kasir dapat bukti titip untuk kerja
  if (!navigator.onLine) { layarBukti(d); pesan("Masuk antrean. Kirim saat online.", true); return null; }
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

// jam order dikirim supaya server memakai harga & promo saat order dibuat
const denganWaktu = d => d.jenis === "order" ? { ...d, p: { ...d.p, waktu: d.waktu } } : d;

async function kirimSemua() {
  const antre = drafTertunda().sort((a, b) => a.waktu.localeCompare(b.waktu));
  if (antre.some(d => d.metode === "tunai" && d.bayar > 0)) {
    let s;
    try { s = await batasWaktu(shiftTerbuka()); } catch { return pesan("Masih belum tersambung"); }
    if (!s) {
      alert("Buka shift dulu. Isi modal awal TANPA uang dari order antrean.");
      await mintaModalAwal();
    }
  }
  const masuk = [], gagal = [];
  for (const d of antre) {
    try {
      const h = await batasWaktu(kirimLagi(denganWaktu(d)));
      hapusDraf(d);
      masuk.push(d.nama + " → " + (h.no_nota || "tersimpan") +
        (d.jenis === "order" && h.total !== d.total ? " (total jadi " + rupiah(h.total) + ", cek!)" : ""));
    } catch (e) {
      if (!ditolakServer(e)) { gagal.push("Koneksi putus, sisanya belum dikirim"); break; }
      gagal.push(d.nama + " ditolak: " + e.message);
    }
  }
  layarTertunda();
  alert([masuk.length + " terkirim", ...masuk, ...gagal].join("\n"));
}

async function kirimUlang(d) {
  try {
    if (d.metode === "tunai" && d.bayar > 0 && !await batasWaktu(shiftTerbuka())) await mintaModalAwal();
    const h = await batasWaktu(kirimLagi(denganWaktu(d)));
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

const kode = d => d.kunci.slice(0, 6).toUpperCase();

function layarBukti(d) {
  const jam = new Date(d.waktu).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
  const isi = [akun.laundry, "BUKTI TITIP SEMENTARA", "Nama: " + d.nama, "Waktu: " + jam, "Kasir: " + d.staf.nama,
    ...d.rincian, "Total: " + rupiah(d.total), "Dibayar: " + rupiah(d.bayar) + (d.bayar ? " (" + NAMA_METODE[d.metode] + ")" : ""),
    "Kode: " + kode(d), "Bukan nota resmi. Nota menyusul setelah tercatat di sistem."];
  const baris = (teks, gaya) => teks.flatMap(t => potong(t).map(x => ({ t: x, ...gaya })));
  halaman("Bukti titip", "Kode antrean " + kode(d), [
    d.kembalian > 0 && el("div", { class: "info" }, "Kembalian " + rupiah(d.kembalian)),
    el("div", { class: "card" }, ...isi.map(t => el("div", {}, t))),
    el("button", { onclick: aman(() => cetak(baris(isi, { tengah: true }))) }, "🖨️ Cetak bukti pelanggan"),
    d.jenis === "order" && el("button", { class: "soft", onclick: aman(() => cetak(baris(
      ["LABEL KERJA " + kode(d), d.nama, jam, ...d.rincian], { tinggi: true, tebal: true }))) }, "🏷️ Cetak label kerja"),
    d.jenis === "order" && el("button", { onclick: aman(layarOrderBaru) }, "➕ Order baru lagi"),
    el("button", { class: "soft", onclick: () => layarTertunda() }, "Lihat antrean"),
    el("button", { class: "plain", onclick: () => layarBeranda() }, "Kembali ke beranda")
  ].filter(Boolean));
}

function layarTertunda() {
  const daftar = drafTertunda();
  halaman("Antrean order", "Belum tersimpan di server. Jangan hapus data browser", [
    el("div", { class: "info" }, "Saat internet sudah ada, tekan Kirim semua. Aman diulang, tidak jadi dobel."),
    daftar.length ? el("button", { onclick: aman(kirimSemua) }, "📤 Kirim semua (" + daftar.length + ")")
      : el("div", { class: "card" }, "Antrean kosong."),
    ...daftar.map(d => el("div", { class: "card" },
      el("h2", {}, kode(d) + " · " + (d.jenis === "lunas" ? "Pelunasan · " : "") + d.nama),
      el("div", {}, new Date(d.waktu).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" }) + " · " + d.staf.nama),
      ...d.rincian.map(t => el("div", {}, t)),
      barisNilai("Total", rupiah(d.total)), barisNilai("Sudah dibayar", rupiah(d.bayar)),
      el("button", { onclick: aman(() => kirimUlang(d)) }, "Kirim yang ini"),
      el("button", { class: "soft", onclick: () => layarBukti(d) }, "🧾 Bukti & label"),
      el("button", { class: "plain", onclick: aman(() => batalkanDraf(d)) }, "Batalkan order tertunda"))),
    el("button", { class: "plain", onclick: () => layarBeranda() }, "Kembali ke beranda")
  ]);
}

// ---------- data yang disimpan di HP untuk dipakai saat offline ----------
const ingat = (nama, isi) => { try { localStorage.setItem("simpan_" + nama, JSON.stringify(isi)); } catch {} };
const ingatan = nama => { try { return JSON.parse(localStorage.getItem("simpan_" + nama)); } catch { return null; } };
const lupakan = (...nama) => nama.forEach(n => localStorage.removeItem("simpan_" + n));

async function ambilLayanan() {
  const { data, error } = await sb.from("layanan")
    .select("id,nama,harga,satuan,paket,lama_jam").eq("aktif", true).order("nama");
  if (error) throw error;
  ingat("layanan", { laundry_id: akun.laundry_id, data });
  return data;
}
async function muatLayanan() {
  try { if (navigator.onLine) return await batasWaktu(ambilLayanan(), 6000); } catch {}
  const c = ingatan("layanan");
  if (c?.laundry_id === akun.laundry_id) return c.data;
  throw new Error("Daftar layanan belum tersimpan di HP ini. Perlu internet sekali.");
}

const pelangganSimpan = () => {
  const c = ingatan("pelanggan");
  return c?.laundry_id === akun.laundry_id ? c.data : [];
};
const hpTerdaftar = hp => pelangganSimpan().some(p => p.hp === hp);
async function cariPelanggan(q) {
  if (navigator.onLine) try {
    const r = await batasWaktu(sb.from("pelanggan").select("id,nama,hp").eq("aktif", true)
      .or(`nama.ilike.%${q}%,hp.ilike.%${q}%`).limit(5), 5000);
    if (!r.error) return r.data;
  } catch {}
  const k = q.toLowerCase();
  return pelangganSimpan().filter(p => p.nama.toLowerCase().includes(k) || p.hp.includes(k)).slice(0, 5);
}

const promoAsli = ambilPromo;
ambilPromo = async function (mentah) {
  let p = navigator.onLine ? await batasWaktu(promoAsli(true), 5000).catch(() => null) : null;
  if (p) ingat("promo", { laundry_id: akun.laundry_id, data: p });
  else {
    const c = ingatan("promo");
    p = c?.laundry_id === akun.laundry_id ? { ...c.data } : null;
  }
  if (p && !mentah) for (const n of ["diskon", "promo"]) p[n + "_aktif"] = statusAturan(p, n).jalan;
  return p;
};

let segarTerakhir = 0;
async function segarkan() {
  ingat("sesi", { akun, staf });
  if (!navigator.onLine || Date.now() - segarTerakhir < 60000) return;
  segarTerakhir = Date.now();
  try {
    await ambilLayanan();
    await ambilPromo(true);
    ingat("pelanggan", { laundry_id: akun.laundry_id, data: await semuaBaris(() =>
      sb.from("pelanggan").select("id,nama,hp").eq("aktif", true).order("id")) });
  } catch { segarTerakhir = 0; }
}

// ---------- peringatan ----------
const pitaPutus = el("div", { class: "putus", role: "status" },
  "📡 Perangkat tidak terhubung ke internet. Order masuk antrean.");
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
  segarkan();
  const n = drafTertunda().length;
  if (n) document.querySelector("#app main").prepend(
    el("button", { class: "bahaya", onclick: () => layarTertunda() }, "⚠️ " + n + " order di antrean. Kirim di sini"));
};

// Dibuka tanpa internet: lanjutkan dengan orang yang terakhir masuk di HP ini.
function lanjutOffline() {
  const c = ingatan("sesi");
  akun = c.akun; staf = c.staf;
  layarBeranda();
}
const bisaLanjut = () => { const c = ingatan("sesi"); return !!(c?.staf && c.akun?.role !== "owner"); };

const mulaiSebelumDraf = mulai;
mulai = async function () {
  if (!navigator.onLine && bisaLanjut()) return lanjutOffline();
  try { await mulaiSebelumDraf(); }
  catch (e) { if (bisaLanjut()) return lanjutOffline(); throw e; }
  const judul = document.querySelector("#app h1")?.textContent;
  if (!/Belum tersambung|Kasir Laundry/.test(judul || "")) return;
  const main = document.querySelector("#app main");
  const n = semuaDraf().filter(d => !d.batal).length;
  if (bisaLanjut() && judul === "Belum tersambung")
    main.prepend(el("button", { onclick: lanjutOffline }, "Lanjut tanpa internet"));
  if (n) main.prepend(el("div", { class: "info" }, n + " order di antrean masih ada di HP ini."));
};

// ganti orang / keluar akun: jangan biarkan dilanjutkan tanpa PIN
const namaSebelumDraf = layarNama;
layarNama = async function () {
  lupakan("sesi");
  return namaSebelumDraf();
};
const keluarSebelumDraf = keluarAkun;
keluarAkun = async function () {
  lupakan("sesi", "layanan", "pelanggan", "promo");
  segarTerakhir = 0;
  return keluarSebelumDraf();
};

// simpan file app di HP supaya tetap bisa dibuka tanpa internet
if ("serviceWorker" in navigator && !window.Capacitor?.isNativePlatform?.())
  navigator.serviceWorker.register("sw.js").catch(() => {});
