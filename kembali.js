"use strict";
// Berlaku di SEMUA layar: tombol back HP = tombol "Kembali" di layar

// ============================================================
// TOMBOL BACK HP = tombol "Kembali" di layar
// ============================================================
const pasangPenjaga = () => { if (!history.state?.jaga) history.pushState({ jaga: true }, ""); };
addEventListener("click", pasangPenjaga, true);
let siapKeluar = false;
addEventListener("popstate", () => {
  const tombol = [...document.querySelectorAll("#app button")];
  const cari = r => tombol.find(b => r.test(b.textContent.trim()));
  const kembali = cari(/^(Kembali( ke beranda)?|Balik ke kasir)$/) || cari(/Ubah data$/) || cari(/^Batal$/);
  if (kembali) { kembali.click(); pasangPenjaga(); return; }
  // layar utama: back dua kali baru keluar
  if (siapKeluar) return history.back();
  siapKeluar = true;
  pesan("Tekan back sekali lagi untuk keluar", true);
  setTimeout(() => { siapKeluar = false; pasangPenjaga(); }, 2000);
});
