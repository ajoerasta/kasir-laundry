"use strict";

// Dua nilai ini memang publik. Data dijaga oleh RLS di database.
const URL_PROYEK = "https://bqymorwgkkgmllfgstjw.supabase.co";
const KUNCI_PUBLIK = "sb_publishable_ZIKMvfKwvYD0HUF6X8c3WA_vrs0kxJ_";
const app = document.getElementById("app");

// buat elemen; teks selalu lewat textContent supaya nama tidak bisa menyisipkan kode
function el(tag, attr, ...anak) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attr || {})) {
    if (k.startsWith("on")) e[k] = v; else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...anak.filter(a => a !== false && a != null));
  return e;
}

let jedaPesan;
function pesan(teks, ok) {
  const m = document.getElementById("msg");
  m.textContent = teks; m.className = ok ? "ok" : ""; m.style.display = "block";
  clearTimeout(jedaPesan); jedaPesan = setTimeout(() => m.style.display = "none", 4000);
}

function halaman(judul, sub, isi, owner) {
  app.replaceChildren(
    el("header", { class: owner ? "owner" : "" }, el("h1", {}, judul), el("p", {}, sub)),
    el("main", {}, ...isi));
  window.scrollTo(0, 0);
}

if (!window.supabase) {
  halaman("Gagal memuat", "Cek internet, lalu muat ulang halaman.", []);
  throw new Error("library tidak termuat");
}
const sb = window.supabase.createClient(URL_PROYEK, KUNCI_PUBLIK);

function terjemah(e) {
  const t = (e && e.message) || "";
  if (/invalid login/i.test(t)) return "Email atau password salah";
  if (/fetch|network/i.test(t)) return "Tidak ada koneksi internet";
  return t || "Terjadi kesalahan";
}

async function rpc(nama, arg) {
  const { data, error } = await sb.rpc(nama, arg);
  if (error) throw error;
  return data;
}

// cegah tombol ditekan dobel dan tampilkan error
function aman(fn) {
  return async ev => {
    ev?.preventDefault();
    const t = ev?.submitter || ev?.currentTarget;
    if (t) t.disabled = true;
    try { await fn(ev); } catch (e) { pesan(terjemah(e)); }
    if (t) t.disabled = false;
  };
}

// state global
let akun = null;      // {nama, role, laundry}
let staf = null;      // orang yang sedang pakai HP kasir
let modeOwner = false, terakhirSentuh = 0, terakhirPerpanjang = 0;