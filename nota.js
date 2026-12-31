"use strict";
// nota.js: nota 58mm (Bluetooth), kirim WA, dan pengaturan header/footer + logo.
// Tombolnya disisipkan ke layar yang sudah ada, jadi file lain tidak perlu diubah.

const LEBAR = 32;               // huruf per baris pada kertas 58mm
const LEBAR_LOGO = 256;         // titik; lebar kertas 58mm = 384 titik

// ============================================================
// DATA NOTA
// ============================================================
async function ambil(q) { const { data, error } = await q; if (error) throw error; return data; }
const infoLaundry = () => ambil(sb.from("laundry")
  .select("id,nama,alamat,telp,slogan,catatan_nota,logo_url").eq("id", akun.laundry_id).single());

async function dataNota(id) {
  const [o, items, bayar, l, mentah] = await Promise.all([
    ambil(sb.from("v_order_summary").select("*").eq("id", id).single()),
    ambil(sb.from("order_item").select("nama_layanan,satuan,qty,harga,subtotal").eq("order_id", id)),
    ambil(sb.from("pembayaran").select("jumlah,metode,waktu").eq("order_id", id).order("waktu")),
    infoLaundry(),
    ambil(sb.from("order").select("staf_id").eq("id", id).single())
  ]);
  let kasir = "";
  if (mentah.staf_id) {
    const s = await ambil(sb.from("staf").select("nama").eq("id", mentah.staf_id));
    kasir = s[0]?.nama || "";
  }
  return { o, items, bayar, l, kasir };
}

// ============================================================
// SUSUN TEKS  -> daftar {t: teks, tengah, besar, tebal}
// ============================================================
const bersih = t => String(t ?? "").normalize("NFKD").replace(/[^\x20-\x7E\n]/g, "");
const uang = n => Number(n || 0).toLocaleString("id-ID");
const tanggal = t => t ? new Date(t).toLocaleString("id-ID",
  { timeZone: "Asia/Jakarta", day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : "-";
const NAMA_METODE = { tunai: "Cash", transfer: "Transfer", qris: "QRIS" };

function potong(teks, lebar = LEBAR) {
  const hasil = [];
  for (const paragraf of bersih(teks).split("\n")) {
    let baris = "";
    for (let kata of paragraf.split(/\s+/).filter(Boolean)) {
      while (kata.length > lebar) {
        if (baris) { hasil.push(baris); baris = ""; }
        hasil.push(kata.slice(0, lebar)); kata = kata.slice(lebar);
      }
      if (!baris) baris = kata;
      else if (baris.length + 1 + kata.length <= lebar) baris += " " + kata;
      else { hasil.push(baris); baris = kata; }
    }
    if (baris) hasil.push(baris);
  }
  return hasil;
}
function kiriKanan(a, b) {
  a = bersih(a); b = bersih(b);
  if (a.length + b.length + 1 > LEBAR) return [...potong(a), b.padStart(LEBAR)];
  return [a + b.padStart(LEBAR - a.length)];
}

function susun({ o, items, bayar, l, kasir }, jenis) {
  const b = [];
  const tulis = (t, gaya) => potong(t, gaya?.besar ? LEBAR / 2 : LEBAR).forEach(x => b.push({ t: x, ...gaya }));
  const lr = (a, c, gaya) => kiriKanan(a, c).forEach(x => b.push({ t: x, ...gaya }));
  const garis = () => b.push({ t: "-".repeat(LEBAR) });
  const qty = i => Number(i.qty).toLocaleString("id-ID") + " " + i.satuan;

  if (jenis === "karyawan") {
    tulis("NOTA KARYAWAN", { tengah: true, tebal: true });
    tulis(o.no_nota, { tengah: true, besar: true });
    tulis(o.nama_pelanggan, { tengah: true, besar: true });
    garis();
    tulis("Selesai: " + tanggal(o.tgl_janji), { tebal: true });
    items.forEach(i => lr(i.nama_layanan, qty(i)));
    if (o.jumlah_potong) tulis("Jumlah: " + o.jumlah_potong + " potong");
    if (o.keterangan) tulis("Noda/robek: " + o.keterangan);
    garis();
    tulis(o.sisa > 0 ? "BELUM LUNAS: " + uang(o.sisa) : "LUNAS", { tengah: true, tebal: true });
    return b;
  }

  tulis(l.nama, { tengah: true, besar: true });
  if (l.alamat) tulis(l.alamat, { tengah: true });
  if (l.telp) tulis("Telp/WA: " + l.telp, { tengah: true });
  if (l.slogan) tulis(l.slogan, { tengah: true });
  garis();
  tulis("No: " + o.no_nota);
  tulis("Masuk: " + tanggal(o.tgl_masuk));
  tulis("Nama: " + o.nama_pelanggan);
  if (kasir) tulis("Kasir: " + kasir);
  garis();
  items.forEach(i => { tulis(i.nama_layanan); lr("  " + qty(i) + " x " + uang(i.harga), uang(i.subtotal)); });
  garis();
  if (o.ongkir) lr("Ongkir", uang(o.ongkir));
  if (o.diskon) lr("Diskon", "-" + uang(o.diskon));
  lr("TOTAL", uang(o.total), { tebal: true });
  bayar.forEach(p => lr("Bayar " + NAMA_METODE[p.metode], uang(p.jumlah)));
  if (o.status === "batal") tulis("** ORDER DIBATALKAN **", { tengah: true, tebal: true });
  else if (o.sisa > 0) lr("SISA", uang(o.sisa), { tebal: true });
  else tulis("** LUNAS **", { tengah: true, tebal: true });
  garis();
  if (o.jumlah_potong) tulis("Jumlah: " + o.jumlah_potong + " potong");
  if (o.keterangan) { tulis("KONDISI SAAT DITERIMA:", { tebal: true }); tulis(o.keterangan); }
  tulis("Selesai: " + tanggal(o.tgl_janji), { tebal: true });
  if (l.catatan_nota) { garis(); tulis(l.catatan_nota, { tengah: true }); }
  return b;
}

// ============================================================
// LOGO -> hitam putih
// ============================================================
function muatGambar(src) {
  return new Promise((ok, gagal) => {
    const g = new Image();
    g.onload = () => ok(g);
    g.onerror = () => gagal(new Error("Gambar tidak bisa dibaca"));
    g.src = src;
  });
}
function bacaFile(f) {
  return new Promise((ok, gagal) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => gagal(new Error("File tidak bisa dibaca"));
    r.readAsDataURL(f);
  });
}
function kanvas(gambar, w, h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const x = c.getContext("2d");
  x.fillStyle = "#fff"; x.fillRect(0, 0, w, h);
  x.drawImage(gambar, 0, 0, w, h);
  return { c, x };
}
async function siapkanLogo(file) {
  const g = await muatGambar(await bacaFile(file));
  const skala = Math.min(LEBAR_LOGO / g.width, 160 / g.height);
  const { c, x } = kanvas(g, Math.max(8, Math.round(g.width * skala)), Math.max(1, Math.round(g.height * skala)));
  const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const v = p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11 < 150 ? 0 : 255;
    p[i] = p[i + 1] = p[i + 2] = v; p[i + 3] = 255;
  }
  x.putImageData(d, 0, 0);
  return c.toDataURL("image/png");
}
// perintah ESC/POS "GS v 0" untuk gambar, diletakkan di tengah kertas 384 titik
async function rasterLogo(url) {
  const g = await muatGambar(url);
  const lebar = 384, tinggi = g.height, kiri = Math.max(0, Math.floor((lebar - g.width) / 2));
  const c = document.createElement("canvas");
  c.width = lebar; c.height = tinggi;
  const x = c.getContext("2d");
  x.fillStyle = "#fff"; x.fillRect(0, 0, lebar, tinggi);
  x.drawImage(g, kiri, 0);
  const p = x.getImageData(0, 0, lebar, tinggi).data, perBaris = lebar / 8;
  const hasil = [];
  // dipotong per 24 baris supaya memori printer tidak penuh
  for (let y0 = 0; y0 < tinggi; y0 += 24) {
    const h = Math.min(24, tinggi - y0), bit = new Uint8Array(perBaris * h);
    for (let y = 0; y < h; y++)
      for (let i = 0; i < lebar; i++)
        if (p[((y0 + y) * lebar + i) * 4] < 128) bit[y * perBaris + (i >> 3)] |= 0x80 >> (i & 7);
    hasil.push(0x1d, 0x76, 0x30, 0, perBaris, 0, h, 0, ...bit);
  }
  return hasil;
}

// ============================================================
// PRINTER BLUETOOTH
// ============================================================
const LAYANAN_PRINTER = [
  "000018f0-0000-1000-8000-00805f9b34fb", "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455", "0000ff00-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb", "0000fee7-0000-1000-8000-00805f9b34fb"
];
let alat = null, saluran = null, sedangCetak = false;

async function sambungPrinter() {
  if (!navigator.bluetooth) throw new Error("Browser ini tidak bisa cetak Bluetooth. Pakai Chrome di Android.");
  if (saluran && alat?.gatt.connected) return saluran;
  saluran = null;
  if (!alat) alat = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: LAYANAN_PRINTER });
  try {
    const server = await alat.gatt.connect();
    for (const s of await server.getPrimaryServices()) {
      const c = (await s.getCharacteristics()).find(c => c.properties.write || c.properties.writeWithoutResponse);
      if (c) return (saluran = c);
    }
    throw new Error("Perangkat ini bukan printer yang dikenali");
  } catch (e) { alat = null; throw e; }
}

async function cetak(baris, logo) {
  if (sedangCetak) return;
  sedangCetak = true;
  try {
    const c = await sambungPrinter();   // dipanggil dulu selagi tap tombol masih berlaku
    const byte = [0x1b, 0x40];
    if (logo) byte.push(0x1b, 0x61, 0, ...await rasterLogo(logo));
    for (const b of baris) {
      byte.push(0x1b, 0x61, b.tengah ? 1 : 0, 0x1b, 0x45, b.tebal ? 1 : 0, 0x1d, 0x21, b.besar ? 0x11 : 0);
      for (const h of b.t) byte.push(h.charCodeAt(0));
      byte.push(10);
    }
    byte.push(0x1d, 0x21, 0, 0x1b, 0x45, 0, 0x1b, 0x61, 0, 10, 10, 10);
    for (let i = 0; i < byte.length; i += 100) {
      const bagian = new Uint8Array(byte.slice(i, i + 100));
      if (c.properties.write) await c.writeValueWithResponse(bagian);
      else { await c.writeValueWithoutResponse(bagian); await new Promise(r => setTimeout(r, 30)); }
    }
    pesan("Terkirim ke printer", true);
  } catch (e) {
    saluran = null;
    if (e.name !== "NotFoundError") throw e;   // NotFoundError = batal pilih printer
  } finally { sedangCetak = false; }
}

// ============================================================
// NOTA BENTUK GAMBAR (untuk dikirim lewat WA)
// ============================================================
const kodeCek = id => String(id).replace(/-/g, "").slice(0, 8).toUpperCase();
function bungkus(x, teks, lebar) {
  const hasil = [];
  for (const paragraf of String(teks).split("\n")) {
    let baris = "";
    for (let kata of paragraf.split(/\s+/)) {
      if (baris && x.measureText(baris + " " + kata).width <= lebar) { baris += " " + kata; continue; }
      if (baris) hasil.push(baris);
      while (kata.length > 1 && x.measureText(kata).width > lebar) {
        let n = kata.length;
        while (n > 1 && x.measureText(kata.slice(0, n)).width > lebar) n--;
        hasil.push(kata.slice(0, n)); kata = kata.slice(n);
      }
      baris = kata;
    }
    hasil.push(baris);
  }
  return hasil;
}

async function gambarNota({ o, items, bayar, l, kasir }) {
  const L = 800, T = 44, LBR = L - T * 2;
  const NILA = "#312e81", UNGU = "#4f46e5", ABU = "#64748b", GELAP = "#0f172a";
  const logo = l.logo_url ? await muatGambar(l.logo_url) : null;
  const ukur = document.createElement("canvas").getContext("2d");
  const font = (px, tebal) => (tebal ? "bold " : "") + px + "px system-ui, Roboto, sans-serif";

  // digambar dua kali: pertama untuk mengukur tinggi, kedua ke kanvas asli
  function isi(x) {
    const tulis = (t, kiri, atas, px, warna, tebal, rata) => {
      x.font = font(px, tebal); x.fillStyle = warna; x.textAlign = rata || "left"; x.textBaseline = "top";
      x.fillText(t, kiri, atas);
    };
    const paragraf = (t, kiri, atas, lebar, px, warna, tebal, rata) => {
      x.font = font(px, tebal);
      for (const b of bungkus(x, t, lebar)) { tulis(b, kiri, atas, px, warna, tebal, rata); atas += px * 1.35; }
      return atas;
    };
    const kotak = (kiri, atas, w, h, r, warna) => {
      x.fillStyle = warna; x.beginPath(); x.roundRect(kiri, atas, w, h, r); x.fill();
    };

    // kepala
    const kiriTeks = logo ? T + 172 : T, lebarTeks = L - kiriTeks - T;
    x.font = font(40, true);
    const barisNama = bungkus(x, l.nama, lebarTeks);
    x.font = font(22);
    const kontak = [l.alamat, l.telp && "Telp/WA: " + l.telp].filter(Boolean).flatMap(t => bungkus(x, t, lebarTeks));
    const tinggiKepala = Math.max(212, 100 + barisNama.length * 54 + kontak.length * 30 + (l.slogan ? 34 : 0));
    const g = x.createLinearGradient(0, 0, L, tinggiKepala);
    g.addColorStop(0, "#312e81"); g.addColorStop(1, "#0e7490");
    x.fillStyle = g; x.fillRect(0, 0, L, tinggiKepala);
    x.strokeStyle = "rgba(255,255,255,.10)"; x.lineWidth = 2;
    x.save(); x.beginPath(); x.rect(0, 0, L, tinggiKepala); x.clip();
    for (let r = 40; r < 320; r += 26) { x.beginPath(); x.arc(L - 40, 10, r, 0, Math.PI * 2); x.stroke(); }
    x.restore();
    if (logo) {
      kotak(T, 34, 144, 144, 26, "#fff");
      const s = Math.min(124 / logo.width, 124 / logo.height);
      x.drawImage(logo, T + 72 - logo.width * s / 2, 106 - logo.height * s / 2, logo.width * s, logo.height * s);
    }
    tulis("NOTA LAUNDRY", kiriTeks, 36, 20, "#a5f3fc", true);
    let y = 66;
    for (const b of barisNama) { tulis(b, kiriTeks, y, 40, "#fff", true); y += 54; }
    for (const b of kontak) { tulis(b, kiriTeks, y, 22, "#e0e7ff"); y += 30; }
    if (l.slogan) paragraf(l.slogan, kiriTeks, y + 4, lebarTeks, 20, "#a5f3fc");

    // data order
    y = tinggiKepala + 28;
    const sel = [["No. Nota", o.no_nota], ["Pelanggan", o.nama_pelanggan], ["Tgl masuk", tanggal(o.tgl_masuk)],
      ["Tgl selesai", tanggal(o.tgl_janji)], ["Kasir", kasir || "-"], ["No. HP", o.hp_pelanggan || "-"]];
    for (let i = 0; i < sel.length; i += 2) {
      let bawah = y;
      sel.slice(i, i + 2).forEach(([judul, nilai], k) => {
        const kiri = T + k * (LBR / 2);
        tulis(judul, kiri, y, 18, ABU);
        bawah = Math.max(bawah, paragraf(nilai, kiri, y + 24, LBR / 2 - 16, 24, GELAP, true));
      });
      y = bawah + 14;
    }

    // tabel
    y += 8;
    kotak(T, y, LBR, 48, 10, NILA);
    const kolom = [T + 16, T + 410, T + 556, T + LBR - 16];
    ["Layanan", "Jumlah", "Harga", "Subtotal"].forEach((t, i) =>
      tulis(t, kolom[i], y + 13, 20, "#fff", true, i ? "right" : "left"));
    y += 48;
    items.forEach((i, n) => {
      x.font = font(22);
      const nama = bungkus(x, i.nama_layanan, 260);
      const h = nama.length * 30 + 22;
      x.fillStyle = n % 2 ? "rgba(79,70,229,.04)" : "rgba(79,70,229,.09)"; x.fillRect(T, y, LBR, h);
      nama.forEach((t, k) => tulis(t, kolom[0], y + 12 + k * 30, 22, GELAP));
      tulis(Number(i.qty).toLocaleString("id-ID") + " " + i.satuan, kolom[1], y + 12, 22, GELAP, false, "right");
      tulis(uang(i.harga), kolom[2], y + 12, 22, GELAP, false, "right");
      tulis(uang(i.subtotal), kolom[3], y + 12, 22, GELAP, true, "right");
      y += h;
    });
    x.fillStyle = NILA; x.fillRect(T, y, LBR, 3);
    y += 22;

    // total dan cap status
    const atasTotal = y;
    const jumlah = (judul, nilai, tebal, warna) => {
      tulis(judul, T + 370, y, tebal ? 28 : 22, warna || GELAP, tebal);
      tulis(nilai, kolom[3], y, tebal ? 28 : 22, warna || GELAP, tebal, "right");
      y += tebal ? 44 : 34;
    };
    if (o.ongkir) jumlah("Ongkir", uang(o.ongkir));
    if (o.diskon) jumlah("Diskon", "-" + uang(o.diskon));
    jumlah("TOTAL", "Rp" + uang(o.total), true, NILA);
    bayar.forEach(p => jumlah("Bayar " + NAMA_METODE[p.metode], uang(p.jumlah)));
    if (o.status !== "batal" && o.sisa > 0) jumlah("SISA", "Rp" + uang(o.sisa), true, "#b91c1c");
    const [cap, warna] = o.status === "batal" ? ["BATAL", "#64748b"] : o.sisa <= 0 ? ["LUNAS", "#047857"]
      : bayar.length ? ["DP", "#c2410c"] : ["BELUM LUNAS", "#b91c1c"];
    x.save();
    x.translate(T + 170, atasTotal + 62); x.rotate(-0.14);
    x.strokeStyle = warna; x.lineWidth = 6; x.beginPath(); x.roundRect(-140, -42, 280, 84, 14); x.stroke();
    x.lineWidth = 2; x.beginPath(); x.roundRect(-131, -33, 262, 66, 9); x.stroke();
    tulis(cap, 0, -20, cap.length > 6 ? 32 : 42, warna, true, "center");
    x.restore();
    y = Math.max(y, atasTotal + 140) + 10;

    if (o.jumlah_potong || o.keterangan) {
      tulis("Kondisi saat diterima", T, y, 20, NILA, true); y += 30;
      if (o.jumlah_potong) y = paragraf("Jumlah: " + o.jumlah_potong + " potong", T, y, LBR, 20, GELAP);
      if (o.keterangan) y = paragraf(o.keterangan, T, y, LBR, 20, GELAP);
      y += 16;
    }
    if (l.catatan_nota) {
      tulis("Catatan", T, y, 20, NILA, true); y += 30;
      y = paragraf(l.catatan_nota, T, y, LBR, 19, ABU) + 16;
    }

    // kaki: kode cek
    x.fillStyle = NILA; x.fillRect(0, y, L, 150);
    tulis("KODE CEK", T, y + 24, 18, "#a5f3fc", true);
    x.font = "bold 40px monospace"; x.fillStyle = "#fff"; x.fillText(kodeCek(o.id), T, y + 50);
    tulis("Cocokkan nota ini di kasir.", L - T, y + 30, 20, "#fff", true, "right");
    tulis("Data di sistem laundry yang berlaku.", L - T, y + 60, 19, "#c7d2fe", false, "right");
    tulis("Gambar dibuat " + tanggal(new Date()), L - T, y + 98, 17, "#a5b4fc", false, "right");
    tulis("Terima kasih", T, y + 108, 18, "#a5b4fc");
    return { atas: tinggiKepala, bawah: y, tinggi: y + 150 };
  }

  const ukuran = isi(ukur);
  const c = document.createElement("canvas");
  c.width = L; c.height = Math.ceil(ukuran.tinggi);
  const x = c.getContext("2d");
  x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
  isi(x);

  // pola pengaman di atas seluruh badan nota, supaya bekas tempelan angka kelihatan
  x.save();
  x.beginPath(); x.rect(0, ukuran.atas, L, ukuran.bawah - ukuran.atas); x.clip();
  x.strokeStyle = "rgba(14,116,144,.13)"; x.lineWidth = 1;
  for (let y0 = ukuran.atas; y0 < ukuran.bawah; y0 += 14) {
    x.beginPath();
    for (let i = 0; i <= L; i += 4) x.lineTo(i, y0 + Math.sin(i / 17 + y0) * 6);
    x.stroke();
  }
  const cap = [l.nama, o.no_nota, "Rp" + uang(o.total), kodeCek(o.id)].join("  •  ") + "  •  ";
  x.translate(L / 2, (ukuran.atas + ukuran.bawah) / 2); x.rotate(-0.45);
  x.font = font(17, true); x.fillStyle = "rgba(49,46,129,.10)"; x.textAlign = "left";
  const panjang = x.measureText(cap).width, jauh = c.height;
  for (let y0 = -jauh, n = 0; y0 < jauh; y0 += 46, n++)
    for (let i = -jauh - (n % 3) * panjang / 3; i < jauh; i += panjang) x.fillText(cap, i, y0);
  x.restore();
  return c;
}
function simpanGambar(file) {
  const url = URL.createObjectURL(file);
  const a = el("a", { href: url, download: file.name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
async function bagikanGambar(file) {
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); }
    catch (e) { if (e.name !== "AbortError") throw e; }   // AbortError = batal
  } else {
    simpanGambar(file);
    pesan("Gambar disimpan. Lampirkan dari WhatsApp.", true);
  }
}

// ============================================================
// TOMBOL CETAK & WA
// ============================================================
async function tombolNota(id) {
  // data disiapkan lebih dulu: Bluetooth & WA harus dipanggil langsung dari tap
  const d = await dataNota(id);
  let hp = String(d.o.hp_pelanggan || "").replace(/\D/g, "");
  if (hp.startsWith("0")) hp = "62" + hp.slice(1);
  const teks = susun(d, "pelanggan").map(b => b.t).join("\n");
  const wa = "https://wa.me/" + hp + "?text=" + encodeURIComponent("```\n" + teks + "\n```");

  // gambar dibuat di awal supaya menu bagikan bisa langsung terbuka saat ditap
  const kanvasNota = await gambarNota(d);
  const blob = await new Promise(r => kanvasNota.toBlob(r, "image/png"));
  const file = new File([blob], "nota-" + d.o.no_nota + ".png", { type: "image/png" });

  return el("div", { class: "card" }, el("h2", {}, "Nota"),
    el("p", { style: "margin-bottom:10px" }, "Kode cek: ", el("b", {}, kodeCek(d.o.id))),
    el("img", { src: kanvasNota.toDataURL("image/png"), alt: "nota " + d.o.no_nota,
      style: "display:block;width:80%;margin:auto;border:1px solid #c7d2fe;border-radius:8px" }),
    el("button", { onclick: aman(() => bagikanGambar(file)) }, "🖼️ Kirim gambar nota"),
    el("button", { class: "soft", onclick: () => simpanGambar(file) }, "⬇️ Simpan gambar"),
    el("button", { onclick: aman(() => cetak(susun(d, "pelanggan"), d.l.logo_url)) }, "🖨️ Cetak nota pelanggan"),
    el("button", { class: "soft", onclick: aman(() => cetak(susun(d, "karyawan"))) }, "🏷️ Cetak nota karyawan"),
    el("button", { class: "soft", onclick: () => window.open(wa, "_blank", "noopener") }, "💬 Kirim WA (teks)"));
}

async function sisipkanNota(id) {
  const main = document.querySelector("#app main");
  if (!main || !id) return;
  try {
    const kotak = await tombolNota(id);
    if (main.isConnected) main.insertBefore(kotak, main.children[1] || null);
  } catch (e) { pesan("Nota belum siap: " + terjemah(e)); }
}

const suksesAsli = layarSukses;
layarSukses = function (h, kembalian) { suksesAsli(h, kembalian); sisipkanNota(h.id); };
const detailAsli = layarDetailOrder;
layarDetailOrder = async function (id) { await detailAsli(id); await sisipkanNota(id); };

// ============================================================
// OWNER: PENGATURAN NOTA
// ============================================================
async function layarAturNota() {
  const l = await infoLaundry();
  let logo = l.logo_url || null;
  const isian = (nilai, maks) => el("input", { type: "text", maxlength: maks, value: nilai || "", autocomplete: "off" });
  const nama = isian(l.nama, 32), alamat = isian(l.alamat, 96), telp = isian(l.telp, 20), slogan = isian(l.slogan, 64);
  const catatan = el("textarea", { rows: 4, maxlength: 300,
    style: "width:100%;padding:13px;border:1.5px solid #c7d2fe;border-radius:12px;font:16px system-ui" });
  catatan.value = l.catatan_nota || "";

  const lihatLogo = el("div", { style: "text-align:center" });
  const gambarLogo = () => lihatLogo.replaceChildren(...(logo
    ? [el("img", { src: logo, alt: "logo", style: "max-width:60%;margin-top:8px" }),
       el("button", { type: "button", class: "plain", onclick: () => { logo = null; gambarLogo(); gambarContoh(); } }, "Hapus logo")]
    : []));
  const file = el("input", { type: "file", accept: "image/*", style: "width:100%" });
  file.onchange = aman(async () => {
    if (!file.files[0]) return;
    logo = await siapkanLogo(file.files[0]);
    gambarLogo(); gambarContoh();
  });

  const isiForm = () => ({ nama: nama.value.trim(), alamat: alamat.value.trim() || null, telp: telp.value.trim() || null,
    slogan: slogan.value.trim() || null, catatan_nota: catatan.value.trim() || null, logo_url: logo });
  const contoh = () => susun({ l: isiForm(), kasir: "Ani", bayar: [{ jumlah: 10000, metode: "tunai" }],
    items: [{ nama_layanan: "Cuci Setrika", satuan: "kg", qty: 2.5, harga: 7000, subtotal: 17500 }],
    o: { no_nota: "CTH-010127-001", nama_pelanggan: "Budi", tgl_masuk: new Date(), tgl_janji: new Date(Date.now() + 1728e5),
      total: 17500, sisa: 7500, jumlah_potong: 8, keterangan: "noda tinta di kemeja" } }, "pelanggan");

  const kertas = el("div", { style: "background:#fff;border:1px dashed #94a3b8;padding:10px;font:11px/1.35 monospace;width:fit-content;margin:auto;color:#000" });
  function gambarContoh() {
    kertas.replaceChildren(
      logo ? el("img", { src: logo, alt: "", style: "display:block;margin:auto;width:55%" }) : "",
      ...contoh().map(b => el("div", { style: "white-space:pre;width:32ch;text-align:" + (b.tengah ? "center" : "left") +
        (b.tebal || b.besar ? ";font-weight:700" : "") }, b.t)));
  }
  [nama, alamat, telp, slogan, catatan].forEach(i => i.oninput = gambarContoh);

  halaman("Pengaturan nota", akun.laundry, [
    el("div", { class: "card" },
      el("h2", {}, "Header"),
      el("label", {}, "Logo (paling bagus hitam, latar putih)"), file, lihatLogo,
      el("label", {}, "Nama laundry"), nama, el("label", {}, "Alamat"), alamat,
      el("label", {}, "No. HP / WA"), telp, el("label", {}, "Slogan (opsional)"), slogan,
      el("h2", { style: "margin-top:16px" }, "Footer"),
      el("label", {}, "Catatan di bawah nota"), catatan,
      el("button", { onclick: aman(async () => {
        const isi = isiForm();
        if (!isi.nama) return pesan("Nama laundry wajib diisi");
        const hasil = await ambil(sb.from("laundry").update(isi).eq("id", akun.laundry_id).select("id"));
        if (!hasil.length) return pesan("Tidak tersimpan: hanya owner yang boleh mengubah");
        akun.laundry = isi.nama;
        pesan("Pengaturan nota tersimpan", true);
      }) }, "Simpan")),
    el("div", { class: "card" }, el("h2", {}, "Contoh hasil"), kertas,
      el("button", { class: "soft", onclick: aman(() => cetak(contoh(), logo)) }, "🖨️ Tes cetak")),
    el("button", { class: "plain", onclick: aman(layarOwner) }, "Kembali")
  ], true);
  gambarLogo();
  gambarContoh();
}

const ownerAsli = layarOwner;
layarOwner = async function () {
  await ownerAsli();
  const main = document.querySelector("#app main");
  main.insertBefore(el("button", { class: "soft", onclick: aman(layarAturNota), style: "margin:0 0 12px" },
    "🧾 Pengaturan nota"), main.firstChild);
};
