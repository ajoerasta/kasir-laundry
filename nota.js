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
    // huruf tinggi 2x supaya mudah dibaca; jumlah ditaruh di depan nama layanan
    const jelas = { tinggi: true, tebal: true };
    tulis("Selesai: " + tanggal(o.tgl_janji), jelas);
    items.forEach(i => tulis(qty(i) + "  " + i.nama_layanan, jelas));
    if (o.jumlah_potong) tulis("Jumlah: " + o.jumlah_potong + " potong", jelas);
    if (o.keterangan) tulis("Noda/robek: " + o.keterangan, jelas);
    garis();
    // rincian uang: total, tiap pembayaran + metodenya, sisa
    const rinci = (judul, isi) => {   // spasi dipertahankan supaya titik dua sejajar
      const t = judul.padEnd(9) + ": " + isi;
      if (t.length <= LEBAR) b.push({ t, ...jelas }); else tulis(t, jelas);
    };
    rinci("Total", "Rp" + uang(o.total));
    if (!bayar.length) rinci("DP", "Rp0");
    bayar.forEach((p, n) => rinci(n ? "Pelunasan" : (Number(p.jumlah) < o.total ? "DP" : "Bayar"),
      "Rp" + uang(p.jumlah) + " (" + NAMA_METODE[p.metode] + ")"));
    rinci("Sisa", "Rp" + uang(o.status === "batal" ? 0 : o.sisa));
    tulis(o.status === "batal" ? "** DIBATALKAN **" : o.sisa > 0 ? "BELUM LUNAS" : "LUNAS", { tengah: true, ...jelas });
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
  items.forEach(i => { tulis(i.nama_layanan, { tinggi: true }); lr("  " + qty(i) + " x " + uang(i.harga), uang(i.subtotal), { tinggi: true }); });
  garis();
  if (o.ongkir) lr("Ongkir", uang(o.ongkir));
  if (o.diskon) lr("Diskon", "-" + uang(o.diskon));
  lr("TOTAL", uang(o.total), { tebal: true, tinggi: true });
  bayar.forEach(p => lr("Bayar " + NAMA_METODE[p.metode], uang(p.jumlah)));
  if (o.status === "batal") tulis("** ORDER DIBATALKAN **", { tengah: true, tebal: true });
  else if (o.sisa > 0) lr("SISA", uang(o.sisa), { tebal: true, tinggi: true });
  else { lr("SISA", "0", { tebal: true, tinggi: true }); tulis("** LUNAS **", { tengah: true, tebal: true }); }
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

// Di APK tidak ada Web Bluetooth, jadi pakai plugin bawaan Capacitor.
// Hasilnya dibuat mirip "characteristic" milik Chrome supaya cetak() tidak berubah.
let printerApk = null;
async function sambungPrinterApk() {
  const ble = window.Capacitor.Plugins.BluetoothLe;
  if (!ble) throw new Error("Plugin Bluetooth belum terpasang di APK ini");
  await ble.initialize({});
  if (!printerApk) printerApk = await ble.requestDevice({ optionalServices: LAYANAN_PRINTER });
  const { deviceId } = printerApk;
  try {
    await ble.disconnect({ deviceId }).catch(() => {});
    await ble.connect({ deviceId });
    for (const s of (await ble.getServices({ deviceId })).services) {
      const c = s.characteristics.find(c => c.properties.write || c.properties.writeWithoutResponse);
      if (!c) continue;
      const kirim = jenis => data => ble[jenis]({ deviceId, service: s.uuid, characteristic: c.uuid,
        value: Array.from(data, n => n.toString(16).padStart(2, "0")).join("") });
      return { properties: c.properties, writeValueWithResponse: kirim("write"),
        writeValueWithoutResponse: kirim("writeWithoutResponse") };
    }
    throw new Error("Perangkat ini bukan printer yang dikenali");
  } catch (e) { printerApk = null; throw e; }
}

async function sambungPrinter() {
  if (window.Capacitor?.isNativePlatform?.()) return sambungPrinterApk();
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
      byte.push(0x1b, 0x61, b.tengah ? 1 : 0, 0x1b, 0x45, b.tebal ? 1 : 0, 0x1d, 0x21, b.besar ? 0x11 : b.tinggi ? 0x01 : 0);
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
  // di APK alamatnya https://localhost, jadi link pelanggan diarahkan ke GitHub Pages
  const dasar = location.hostname === "localhost" ? "https://ajoerasta.github.io/kasir-laundry/" : location.href;
  const link = new URL("nota.html?k=" + d.o.id, dasar).href;
  const teks = "Halo " + d.o.nama_pelanggan + ", ini nota " + d.o.no_nota + " dari " + d.l.nama + ".\n" +
    "Total: Rp" + uang(d.o.total) + (d.o.sisa > 0 ? " (sisa Rp" + uang(d.o.sisa) + ")" : " (lunas)") + "\n\n" +
    "Lihat & download nota:\n" + link + "\n\n" +
    "Link aktif sampai 30 hari setelah cucian diambil.";
  const wa = "https://wa.me/" + hp + "?text=" + encodeURIComponent(teks);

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
    el("button", { class: "soft", onclick: () => window.open(wa, "_blank", "noopener") }, "💬 Kirim link nota via WA"));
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
