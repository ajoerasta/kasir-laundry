"use strict";
// Tampilan beranda kasir. Teks tombol sengaja tetap ada (dipakai tombol back HP).

const GAMBAR = {
  cuci: '<rect x="4" y="3" width="16" height="18" rx="3"/><circle cx="12" cy="13.5" r="4.5"/><path d="M7.5 6.5h.01M10.5 6.5h.01"/>',
  tambah: '<path d="M12 5v14M5 12h14"/>',
  daftar: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 3h6v3H9zM9 11h6M9 15h4"/>',
  kas: '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18"/><circle cx="16.5" cy="14.5" r="1"/>',
  kunci: '<path d="M12 3l7 3v5c0 5-3 8.5-7 10-4-1.5-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
  orang: '<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.5 2.5-5.5 6-5.5M13 16h8M18 13l3 3-3 3"/>'
};
function ikonBulat(nama, warna) {
  const s = el("span", { class: "bulat " + (warna || "") });
  s.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + GAMBAR[nama] + "</svg>";
  return s;
}

// logo laundry disimpan di HP supaya tetap tampil saat offline
async function ambilLogo() {
  let c = ingatan("logo");
  if (c?.laundry_id !== akun.laundry_id) c = null;
  if (navigator.onLine) try {
    const { data, error } = await batasWaktu(sb.from("laundry").select("logo_url").eq("id", akun.laundry_id).maybeSingle(), 3000);
    if (!error) { c = { laundry_id: akun.laundry_id, data: data?.logo_url || "" }; ingat("logo", c); }
  } catch {}
  return c?.data || "";
}
const gambarLogo = url => el("img", { src: url, alt: "" });

async function sambutan() {
  if (!akun) return;
  const url = await ambilLogo();
  const lapis = el("div", { class: "sambut", onclick: () => lapis.remove() },
    url ? gambarLogo(url) : el("div", { class: "huruf" }, akun.laundry[0].toUpperCase()),
    el("p", {}, "Selamat datang"), el("h2", {}, akun.laundry));
  document.body.append(lapis);
  setTimeout(() => lapis.remove(), 2500);
}

layarBeranda = function () {
  modeOwner = false;
  const tombol = (kelas, aksi, ikon, teks, kecil) =>
    el("button", { class: kelas, onclick: aman(aksi) }, ikon, el("span", {}, teks, kecil && el("small", {}, kecil)));
  halaman(akun.laundry, "Halo, " + staf.nama, [
    tombol("menu-utama", layarOrderBaru, ikonBulat("tambah"), "Order baru", "Buat transaksi baru"),
    el("div", { class: "menu-kotak" },
      tombol("", layarDaftarOrder, ikonBulat("daftar"), "Daftar order", "Lihat semua order"),
      tombol("", layarKas, ikonBulat("kas", "hijau"), "Kas & shift", "Buka & tutup shift")),
    tombol("menu-baris ganti", async () => { await rpc("keluar_staf"); await layarNama(); }, ikonBulat("orang"), "Ganti orang")
  ]);
  const kepala = document.querySelector("#app header");
  const lambang = el("div", { class: "lambang" }, akun.laundry[0].toUpperCase());
  kepala.classList.add("kepala");
  kepala.replaceChildren(lambang, el("div", {}, ...kepala.childNodes));
  ambilLogo().then(url => { if (url) lambang.replaceChildren(gambarLogo(url)); });
};
