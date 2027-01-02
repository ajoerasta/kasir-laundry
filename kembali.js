"use strict";
// Berlaku di SEMUA layar: tombol back HP = tombol "Kembali" di layar

// ============================================================
// TOMBOL BACK HP = tombol "Kembali" di layar
// ============================================================
// Chrome Android melewati riwayat yang dibuat tanpa sentuhan jari, lalu langsung keluar dari web.
// Jadi penjaga hanya dibuat saat layar benar-benar disentuh, beberapa lapis sekaligus.
const LAPIS = 6;
const lapisSekarang = () => history.state?.jaga || 0;
addEventListener("click", ev => {
  if (!ev.isTrusted) return;   // klik buatan dari tombol back tidak dihitung
  for (let n = lapisSekarang(); n < LAPIS; n++) history.pushState({ jaga: n + 1 }, "");
}, true);

let merapikan = false;
addEventListener("popstate", () => {
  if (merapikan) { merapikan = false; return; }
  const tombol = [...document.querySelectorAll("#app button")];
  const cari = r => tombol.find(b => r.test(b.textContent.trim()));
  const kembali = cari(/^(Kembali( ke beranda)?|Balik ke kasir)$/) || cari(/Ubah data$/) || cari(/^Batal$/);
  if (kembali) return kembali.click();
  // layar utama: buang sisa penjaga, back sekali lagi baru keluar
  const n = lapisSekarang();
  if (n) { merapikan = true; history.go(-n); }
  pesan("Tekan back sekali lagi untuk keluar", true);
});
