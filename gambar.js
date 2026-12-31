"use strict";
// Menggambar nota. Dipakai aplikasi kasir (index.html) dan halaman pelanggan (nota.html).

const uang = n => Number(n || 0).toLocaleString("id-ID");
const tanggal = t => t ? new Date(t).toLocaleString("id-ID",
  { timeZone: "Asia/Jakarta", day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : "-";
const NAMA_METODE = { tunai: "Cash", transfer: "Transfer", qris: "QRIS" };

function muatGambar(src) {
  return new Promise((ok, gagal) => {
    const g = new Image();
    g.onload = () => ok(g);
    g.onerror = () => gagal(new Error("Gambar tidak bisa dibaca"));
    g.src = src;
  });
}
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
    if (o.status !== "batal") jumlah("SISA", "Rp" + uang(o.sisa), true, o.sisa > 0 ? "#b91c1c" : "#047857");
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
  const a = Object.assign(document.createElement("a"), { href: url, download: file.name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
