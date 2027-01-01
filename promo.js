"use strict";
// Diskon & promo: aturan diatur owner, potongan dihitung otomatis.
// Hitungan di sini hanya pratinjau; angka resmi dihitung database (fungsi potongan_otomatis).

const KOLOM_PROMO = "diskon_aktif,diskon_min_kg,diskon_min_belanja,diskon_jenis,diskon_nilai," +
  "promo_aktif,promo_min_kg,promo_gratis_kg,diskon_mulai,diskon_selesai,promo_mulai,promo_selesai";

const hariIni = () => new Date().toLocaleDateString("en-CA");   // YYYY-MM-DD
const tglPendek = t => new Date(t + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });

// keadaan satu aturan ("diskon" / "promo") menurut saklar dan tanggalnya
function statusAturan(p, nama) {
  const mulai = p[nama + "_mulai"], selesai = p[nama + "_selesai"], kini = hariIni();
  if (!p[nama + "_aktif"]) return { jalan: false, teks: "Mati" };
  if (!mulai || !selesai) return { jalan: false, teks: "Belum jalan: tanggal belum diisi" };
  if (kini < mulai) return { jalan: false, teks: "Mulai " + tglPendek(mulai) };
  if (kini > selesai) return { jalan: false, teks: "Sudah berakhir " + tglPendek(selesai) };
  const sisa = Math.round((new Date(selesai) - new Date(kini)) / 864e5);
  return { jalan: true, teks: sisa ? "Aktif, sisa " + sisa + " hari" : "Aktif, berakhir hari ini" };
}

// mentah = true untuk layar owner; selain itu aturan di luar tanggal dianggap mati
async function ambilPromo(mentah) {
  const { data, error } = await sb.from("laundry").select(KOLOM_PROMO).eq("id", akun.laundry_id).maybeSingle();
  if (error || !data) return null;
  if (!mentah) for (const n of ["diskon", "promo"]) data[n + "_aktif"] = statusAturan(data, n).jalan;
  return data;
}

function potonganPromo(items, qty, p) {
  let diskon = 0, promo = 0;
  if (!p) return { jumlah: 0, label: "" };
  const subtotal = items.reduce((a, l) => a + Math.round(l.harga * qty[l.id]), 0);
  const kiloan = items.filter(l => l.satuan === "kg");
  const kg = Math.round(kiloan.reduce((a, l) => a + qty[l.id], 0) * 100) / 100;
  const minKg = Number(p.diskon_min_kg), minRp = Number(p.diskon_min_belanja);
  if (p.diskon_aktif && ((!minKg && !minRp) || (minKg && kg >= minKg) || (minRp && subtotal >= minRp)))
    diskon = p.diskon_jenis === "persen" ? Math.round(subtotal * p.diskon_nilai / 100)
      : Math.min(p.diskon_nilai, subtotal);
  if (p.promo_aktif && kiloan.length && kg >= Number(p.promo_min_kg))
    promo = Math.round(Math.min(Number(p.promo_gratis_kg), kg) * Math.min(...kiloan.map(l => l.harga)));
  return promo > diskon ? { jumlah: promo, label: "Promo gratis " + Number(p.promo_gratis_kg) + " kg" }
    : { jumlah: diskon, label: diskon ? "Diskon" : "" };
}

function teksPromo(p) {
  const hasil = [];
  if (p?.diskon_aktif) {
    const syarat = [Number(p.diskon_min_kg) ? "cuci " + Number(p.diskon_min_kg) + " kg" : "",
      p.diskon_min_belanja ? "belanja " + rupiah(p.diskon_min_belanja) : ""].filter(Boolean).join(" atau ");
    hasil.push("Diskon " + (p.diskon_jenis === "persen" ? p.diskon_nilai + "%" : rupiah(p.diskon_nilai)) +
      (syarat ? " untuk minimal " + syarat : " semua order"));
  }
  if (p?.promo_aktif) hasil.push("Cuci minimal " + Number(p.promo_min_kg) + " kg gratis " + Number(p.promo_gratis_kg) + " kg");
  return hasil;
}

// ---------- OWNER ----------
async function layarPromo() {
  const p = await ambilPromo(true);
  if (!p) return pesan("Fitur ini belum aktif: jalankan SQL diskon & promo dulu");
  const angka = (v, step) => el("input", { type: "number", inputmode: "decimal", min: 0, step, required: true, value: Number(v) });
  const saklar = (teks, nyala) => {
    const cek = el("input", { type: "checkbox", class: "saklar" });
    cek.checked = nyala;
    return { cek, baris: el("label", { class: "judul-saklar" }, el("h2", {}, teks), cek) };
  };
  const tgl = v => el("input", { type: "date", value: v || "" });
  const dMulai = tgl(p.diskon_mulai || hariIni()), dSelesai = tgl(p.diskon_selesai);
  const prMulai = tgl(p.promo_mulai || hariIni()), prSelesai = tgl(p.promo_selesai);
  const d = saklar("Diskon", p.diskon_aktif), pr = saklar("Promo", p.promo_aktif);
  const minKg = angka(p.diskon_min_kg, "any"), minRp = angka(p.diskon_min_belanja, 1), nilai = angka(p.diskon_nilai, 1);
  const jenis = el("select", {}, el("option", { value: "persen" }, "Persen (%)"), el("option", { value: "rupiah" }, "Rupiah (Rp)"));
  jenis.value = p.diskon_jenis;
  const pMin = angka(p.promo_min_kg, "any"), pGratis = angka(p.promo_gratis_kg, "any");

  halaman("Diskon & promo", akun.laundry, [
    el("form", { onsubmit: aman(async () => {
      const isi = { diskon_aktif: d.cek.checked, diskon_min_kg: Number(minKg.value),
        diskon_min_belanja: Number(minRp.value), diskon_jenis: jenis.value, diskon_nilai: Number(nilai.value),
        promo_aktif: pr.cek.checked, promo_min_kg: Number(pMin.value), promo_gratis_kg: Number(pGratis.value),
        diskon_mulai: dMulai.value || null, diskon_selesai: dSelesai.value || null,
        promo_mulai: prMulai.value || null, promo_selesai: prSelesai.value || null };
      for (const n of ["diskon", "promo"]) {
        if (!isi[n + "_aktif"]) continue;
        if (!isi[n + "_mulai"] || !isi[n + "_selesai"]) return pesan("Isi tanggal mulai dan selesai " + n);
        if (isi[n + "_selesai"] < isi[n + "_mulai"]) return pesan("Tanggal selesai " + n + " lebih awal dari mulai");
        if (isi[n + "_selesai"] < hariIni()) return pesan("Tanggal selesai " + n + " sudah lewat");
      }
      if (isi.diskon_jenis === "persen" && isi.diskon_nilai > 100) return pesan("Diskon maksimal 100%");
      if (isi.diskon_aktif && !isi.diskon_nilai) return pesan("Isi besar diskonnya");
      if (isi.promo_aktif && (!isi.promo_gratis_kg || isi.promo_min_kg < isi.promo_gratis_kg))
        return pesan("Minimal cuci harus lebih besar dari kg gratis");
      await cek(sb.from("laundry").update(isi).eq("id", akun.laundry_id));
      pesan("Tersimpan", true);
    }) },
      el("div", { class: "card" }, d.baris,
        el("label", {}, "Berlaku dari"), dMulai, el("label", {}, "Sampai"), dSelesai,
        el("label", {}, "Minimal cuci (kg), isi 0 kalau tidak dipakai"), minKg,
        el("label", {}, "Atau minimal belanja (Rp), isi 0 kalau tidak dipakai"), minRp,
        el("label", {}, "Jenis diskon"), jenis, el("label", {}, "Besar diskon"), nilai),
      el("div", { class: "card" }, pr.baris,
        el("label", {}, "Berlaku dari"), prMulai, el("label", {}, "Sampai"), prSelesai,
        el("label", {}, "Minimal cuci (kg)"), pMin, el("label", {}, "Gratis (kg)"), pGratis),
      el("div", { class: "info" }, "Kalau diskon dan promo sama-sama kena, pelanggan dapat yang potongannya paling besar."),
      el("button", { type: "submit" }, "Simpan")),
    el("button", { class: "plain", onclick: aman(layarOwner) }, "Kembali")
  ], true);
}

// ---------- KASIR: pemberitahuan di beranda ----------
const berandaSebelumPromo = layarBeranda;
layarBeranda = function () {
  berandaSebelumPromo();
  const main = document.querySelector("#app main");
  ambilPromo().then(p => {
    const teks = teksPromo(p);
    if (!teks.length || !main.isConnected) return;
    main.prepend(el("div", { class: "pita" }, el("b", {}, "🎉 Hari ini ada promo!"),
      ...teks.map(t => el("div", {}, t))));
  });
};
