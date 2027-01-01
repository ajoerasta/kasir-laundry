"use strict";
// Kas & shift (kasir) dan rekap (owner).

const KATEGORI = { bahan: "Bahan (deterjen, plastik, dll)", uang_makan: "Uang makan", paket_data: "Paket data",
  lain_lain: "Lain-lain" };

const JENIS_MUTASI = { tambah: "Tambah uang ke laci", ambil: "Diambil owner" };

// Supabase membatasi 1000 baris per permintaan, jadi diambil bertahap
async function semuaBaris(buatQuery) {
  const hasil = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await buatQuery().range(i, i + 999);
    if (error) throw error;
    hasil.push(...data);
    if (data.length < 1000) return hasil;
  }
}
const jumlahkan = (baris, kolom = "jumlah") => baris.reduce((n, b) => n + Number(b[kolom] || 0), 0);
const uangBulat = () => el("input", { type: "number", inputmode: "numeric", min: 0, step: 1, required: true });
const barisNilai = (judul, nilai, kecil) => el("div", { class: "row" },
  el("div", {}, judul, kecil ? el("small", {}, kecil) : false), el("b", {}, nilai));

// ---------- KASIR ----------
async function layarKas() {
  const { data: daftar, error } = await sb.from("shift").select("id,dibuka_pada,modal_awal").is("ditutup_pada", null);
  if (error) throw error;
  const shift = daftar[0];
  const kembali = el("button", { class: "plain", onclick: () => layarBeranda() }, "Kembali ke beranda");

  if (!shift) {
    const modal = uangBulat();
    return halaman("Kas & shift", "Belum ada shift terbuka", [
      el("form", { class: "card", onsubmit: aman(async () => {
        await rpc("buka_shift", { p_modal: Number(modal.value) });
        pesan("Shift dibuka", true);
        await layarKas();
      }) }, el("h2", {}, "Buka shift"), el("label", {}, "Modal awal di laci (Rp)"), modal,
        el("button", { type: "submit" }, "Buka shift")),
      kembali
    ]);
  }

  const keluar = await semuaBaris(() => sb.from("pengeluaran").select("id,kategori,jumlah,catatan")
    .eq("shift_id", shift.id).is("batal_pada", null).order("dibuat_pada"));

  const mutasi = await semuaBaris(() => sb.from("mutasi_kas").select("id,jenis,jumlah,catatan")
    .eq("shift_id", shift.id).is("batal_pada", null).order("dibuat_pada"));
  const jenis = el("select", {}, ...Object.entries(JENIS_MUTASI).map(([v, t]) => el("option", { value: v }, t)));
  const jumlahMutasi = uangBulat(); jumlahMutasi.min = 1;
  const catatanMutasi = el("input", { type: "text", maxlength: 100, autocomplete: "off" });
  const kategori = el("select", {}, ...Object.entries(KATEGORI).map(([v, t]) => el("option", { value: v }, t)));
  const jumlah = uangBulat(); jumlah.min = 1;
  const catatan = el("input", { type: "text", maxlength: 100, autocomplete: "off" });
  const dihitung = uangBulat();
  const catatanTutup = el("input", { type: "text", maxlength: 100, autocomplete: "off" });

  halaman("Kas & shift", "Dibuka " + tanggal(shift.dibuka_pada) + " · modal " + rupiah(shift.modal_awal), [
    el("form", { class: "card", onsubmit: aman(async () => {
      await rpc("catat_pengeluaran", { p_kategori: kategori.value, p_jumlah: Number(jumlah.value),
        p_catatan: catatan.value.trim() || null });
      pesan("Pengeluaran dicatat", true);
      await layarKas();
    }) }, el("h2", {}, "Catat pengeluaran"), el("label", {}, "Untuk"), kategori,
      el("label", {}, "Jumlah (Rp)"), jumlah, el("label", {}, "Catatan (wajib untuk Lain-lain)"), catatan,
      el("button", { type: "submit" }, "Simpan pengeluaran")),
    keluar.length ? el("div", { class: "card" }, el("h2", {}, "Pengeluaran shift ini"),
      ...keluar.map(k => el("div", { class: "row" },
        el("div", {}, rupiah(k.jumlah), el("small", {},
          (KATEGORI[k.kategori] || "Pengembalian") + (k.catatan ? " · " + k.catatan : ""))),
        el("button", { class: "soft", onclick: aman(async () => {
          const alasan = prompt("Alasan membatalkan pengeluaran ini?");
          if (!alasan || !alasan.trim()) return;
          await rpc("batal_pengeluaran", { p_id: k.id, p_alasan: alasan.trim() });
          await layarKas();
        }) }, "Batalkan")))) : false,
    el("form", { class: "card", onsubmit: aman(async () => {
      await rpc("catat_mutasi", { p_jenis: jenis.value, p_jumlah: Number(jumlahMutasi.value),
        p_catatan: catatanMutasi.value.trim() || null });
      pesan("Uang laci dicatat", true);
      await layarKas();
    }) }, el("h2", {}, "Uang laci di luar transaksi"), jenis, el("label", {}, "Jumlah (Rp)"), jumlahMutasi,
      el("label", {}, "Catatan (opsional)"), catatanMutasi, el("button", { type: "submit" }, "Simpan"),
      ...mutasi.map(m => el("div", { class: "row" },
        el("div", {}, rupiah(m.jumlah), el("small", {}, JENIS_MUTASI[m.jenis] + (m.catatan ? " · " + m.catatan : ""))),
        el("button", { type: "button", class: "soft", onclick: aman(async () => {
          if (!confirm("Batalkan catatan " + rupiah(m.jumlah) + "?")) return;
          await rpc("batal_mutasi", { p_id: m.id });
          await layarKas();
        }) }, "Batalkan")))),
    // angka seharusnya sengaja tidak ditampilkan sebelum uang dihitung
    el("form", { class: "card", onsubmit: aman(async () => {
      if (drafTertunda().length) return pesan("Masih ada order belum tersimpan. Selesaikan dulu dari beranda.");
      if (!confirm("Tutup shift dengan uang di laci " + rupiah(Number(dihitung.value)) + "? Tidak bisa diubah.")) return;
      const h = await rpc("tutup_shift", { p_dihitung: Number(dihitung.value),
        p_catatan: catatanTutup.value.trim() || null });
      halaman("Shift ditutup", "Laporkan hasil ini ke owner", [
        el("div", { class: "card" },
          barisNilai("Uang dihitung", rupiah(Number(dihitung.value))),
          barisNilai("Seharusnya", rupiah(h.seharusnya)),
          barisNilai("Selisih", h.selisih === 0 ? "Pas" : (h.selisih > 0 ? "Lebih " : "Kurang ") + rupiah(Math.abs(h.selisih)))),
        el("button", { onclick: () => layarBeranda() }, "Kembali ke beranda")
      ]);
    }) }, el("h2", {}, "Tutup shift"), el("label", {}, "Hitung uang di laci (Rp)"), dihitung,
      el("label", {}, "Catatan (opsional)"), catatanTutup,
      el("button", { type: "submit" }, "Tutup shift")),
    kembali
  ]);
}

// ---------- OWNER ----------
async function layarRekap(periode = "hari") {
  const mulai = new Date(); mulai.setHours(0, 0, 0, 0);
  if (periode === "minggu") mulai.setDate(mulai.getDate() - 6);
  if (periode === "bulan") mulai.setDate(1);
  const dari = mulai.toISOString();

  const [order, bayar, keluar, berjalan, shift] = await Promise.all([
    semuaBaris(() => sb.from("v_order_summary").select("total").gte("tgl_masuk", dari).neq("status", "batal").order("id")),
    semuaBaris(() => sb.from("pembayaran").select("jumlah,metode").gte("waktu", dari).order("id")),
    semuaBaris(() => sb.from("pengeluaran").select("jumlah").gte("dibuat_pada", dari).is("batal_pada", null).order("id")),
    semuaBaris(() => sb.from("v_order_summary").select("status,sisa").neq("status", "batal").order("id")),
    semuaBaris(() => sb.from("shift").select("dibuka_pada,ditutup_pada,modal_awal,uang_dihitung,selisih,catatan")
      .gte("dibuka_pada", dari).order("dibuka_pada", { ascending: false }))
  ]);
  const masuk = jumlahkan(bayar), biaya = jumlahkan(keluar);
  const belumDiambil = berjalan.filter(o => o.status !== "diambil");
  const utang = berjalan.filter(o => o.sisa > 0);
  const pilih = (kode, teks) => el("button", { class: periode === kode ? "" : "soft",
    onclick: aman(() => layarRekap(kode)) }, teks);

  halaman("Rekap", akun.laundry, [
    el("div", { style: "display:flex;gap:8px;margin-bottom:12px" },
      pilih("hari", "Hari ini"), pilih("minggu", "7 hari"), pilih("bulan", "Bulan ini")),
    el("div", { class: "card" }, el("h2", {}, "Order"),
      barisNilai("Jumlah order", String(order.length)), barisNilai("Nilai order", rupiah(jumlahkan(order, "total")))),
    el("div", { class: "card" }, el("h2", {}, "Uang"),
      barisNilai("Uang masuk", rupiah(masuk)),
      ...["tunai", "transfer", "qris"].map(m =>
        barisNilai("– " + NAMA_METODE[m], rupiah(jumlahkan(bayar.filter(b => b.metode === m))))),
      barisNilai("Pengeluaran", rupiah(biaya)),
      barisNilai("Masuk dikurangi keluar", (masuk < biaya ? "−" : "") + rupiah(Math.abs(masuk - biaya)))),
    el("div", { class: "card" }, el("h2", {}, "Saat ini"),
      barisNilai("Cucian belum diambil", String(belumDiambil.length)),
      barisNilai("Belum lunas", rupiah(jumlahkan(utang, "sisa")), utang.length + " order")),
    el("div", { class: "card" }, el("h2", {}, "Shift"),
      shift.length ? false : "Belum ada shift di periode ini.",
      ...shift.slice(0, 30).map(s => barisNilai(tanggal(s.dibuka_pada),
        !s.ditutup_pada ? "Masih buka" : s.selisih === 0 ? "Pas" : (s.selisih > 0 ? "+" : "−") + rupiah(Math.abs(s.selisih)),
        "Modal " + rupiah(s.modal_awal) + (s.catatan ? " · " + s.catatan : "")))),
    el("button", { class: "plain", onclick: aman(layarOwner) }, "Kembali")
  ], true);
}

// ---------- tombol di layar yang sudah ada ----------
const berandaAsli = layarBeranda;
layarBeranda = function () {
  berandaAsli();
  const main = document.querySelector("#app main");
  const tombol = el("button", { class: "soft", onclick: aman(layarKas) }, "💵 Kas & shift");
  main.insertBefore(tombol, main.children[3] || null);
};
