"use strict";
// Halaman pelanggan: tanpa login, hanya membaca satu nota.
const URL_PROYEK = "https://bqymorwgkkgmllfgstjw.supabase.co";
const KUNCI_PUBLIK = "sb_publishable_ZIKMvfKwvYD0HUF6X8c3WA_vrs0kxJ_";

const wadah = document.getElementById("isi");
function buat(tag, isi, atribut) {
  const e = document.createElement(tag);
  Object.assign(e, atribut || {});
  if (isi) e.textContent = isi;
  return e;
}
const tampil = (...anak) => wadah.replaceChildren(...anak);

async function muat() {
  const k = new URLSearchParams(location.search).get("k") || "";
  if (!/^[0-9a-f-]{36}$/i.test(k)) return tampil(buat("p", "Link nota tidak lengkap."));
  // sesi login kasir tidak dipakai di halaman ini
  const sb = window.supabase.createClient(URL_PROYEK, KUNCI_PUBLIK,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await sb.rpc("nota_publik", { p_id: k });
  if (error) throw error;
  if (!data) return tampil(buat("p", "Nota tidak ditemukan."));
  if (data.kedaluwarsa) return tampil(buat("h2", "Link sudah kedaluwarsa"),
    buat("p", "Link nota aktif selama 30 hari setelah cucian diambil. Hubungi laundry untuk info nota ini."));

  const c = await gambarNota(data);
  const blob = await new Promise(r => c.toBlob(r, "image/png"));
  const file = new File([blob], "nota-" + data.o.no_nota + ".png", { type: "image/png" });
  tampil(buat("img", "", { src: c.toDataURL("image/png"), alt: "Nota " + data.o.no_nota }),
    buat("button", "⬇️ Download nota", { onclick: () => simpanGambar(file) }),
    buat("p", data.sampai ? "Link aktif sampai " + new Date(data.sampai).toLocaleDateString("id-ID", { dateStyle: "long" }) + "."
      : "Link aktif sampai 30 hari setelah cucian diambil."));
}

muat().catch(() => tampil(buat("p", "Nota belum bisa dimuat. Cek internet, lalu muat ulang halaman.")));
