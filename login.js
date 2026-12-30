"use strict";

async function mulai() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return layarLogin();
  const p = await sb.from("profiles").select("nama,role,aktif,laundry_id").eq("id", session.user.id).maybeSingle();
  if (p.error) {
    return halaman("Belum tersambung", terjemah(p.error), [el("button", { onclick: aman(mulai) }, "Coba lagi")]);
  }
  if (!p.data || !p.data.aktif) { await keluarAkun(); return pesan("Akun ini belum aktif atau belum punya profil"); }
  const l = await sb.from("laundry").select("nama").eq("id", p.data.laundry_id).maybeSingle();
  akun = { ...p.data, laundry: l.data?.nama || "Laundry" };
  if (akun.role === "owner") return layarOwner();
  await rpc("keluar_staf");
  return layarNama();
}

function layarLogin() {
  const email = el("input", { type: "email", required: true, autocomplete: "username" });
  const sandi = el("input", { type: "password", required: true, autocomplete: "current-password" });
  halaman("Kasir Laundry", "Masuk sekali saja di HP ini", [
    el("form", { class: "card", onsubmit: aman(async () => {
      const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: sandi.value });
      if (error) throw error;
      await mulai();
    }) }, el("label", {}, "Email"), email, el("label", {}, "Password"), sandi,
      el("button", { type: "submit" }, "Masuk"))
  ]);
}

async function keluarAkun() {
  staf = null; akun = null; modeOwner = false;
  await sb.auth.signOut({ scope: "local" });
  layarLogin();
}

const tombolKeluarAkun = () => el("button", { class: "plain", onclick: aman(async () => {
  if (confirm("Keluar dari akun di HP ini? Nanti perlu email dan password lagi.")) await keluarAkun();
}) }, "Keluar akun");

async function daftarStaf() {
  const { data, error } = await sb.from("staf").select("id,nama,pemilik,aktif,wajib_ganti").order("nama");
  if (error) throw error;
  return data;
}

async function layarNama() {
  staf = null; modeOwner = false;
  const semua = (await daftarStaf()).filter(s => s.aktif);
  halaman(akun.laundry, "Siapa yang jaga?", [
    semua.length
      ? el("div", { class: "names" }, ...semua.map(s =>
          el("button", { onclick: () => layarPinMasuk(s) },
            el("span", { class: "ava" }, s.nama[0].toUpperCase()), s.nama)))
      : el("div", { class: "card" }, "Belum ada nama. Owner perlu menambah pegawai dulu dari akun owner."),
    el("button", { class: "plain", onclick: aman(layarNama) }, "Muat ulang"),
    tombolKeluarAkun()
  ]);
}

// keypad PIN; dipanggil selesai(pin) saat jumlah angka sudah pas
function layarPin(judul, sub, panjang, selesai, batal, owner) {
  let pin = "", sibuk = false;
  const titik = el("div", { class: "dots" });
  const gambar = () => titik.textContent = "●".repeat(pin.length) + "○".repeat(panjang - pin.length);
  async function tekan(a) {
    if (sibuk) return;
    if (a === "⌫") pin = pin.slice(0, -1); else if (pin.length < panjang) pin += a;
    gambar();
    if (pin.length === panjang) {
      sibuk = true;
      try { await selesai(pin); } catch (e) { pesan(terjemah(e)); }
      pin = ""; sibuk = false; gambar();
    }
  }
  gambar();
  const tombol = ["1","2","3","4","5","6","7","8","9","","0","⌫"].map(a =>
    a ? el("button", { onclick: () => tekan(a) }, a) : el("span"));
  halaman(judul, sub, [
    el("div", { class: "card" }, titik, el("div", { class: "pad" }, ...tombol)),
    el("button", { class: "plain", onclick: aman(batal) }, "Kembali")
  ], owner);
}

function layarPinMasuk(s) {
  layarPin("Halo, " + s.nama, "Masukkan PIN 4 angka", 4, async pin => {
    const h = await rpc("masuk_staf", { p_staf: s.id, p_pin: pin });
    if (!h.ok) return pesan(h.pesan);
    staf = s;
    if (h.wajib_ganti) layarGantiPin(pin); else layarBeranda();
  }, layarNama);
}

function layarGantiPin(lama) {
  layarPin("Ganti PIN dulu", "Buat PIN baru yang cuma kamu tahu", 4, async baru => {
    layarPin("Ulangi PIN baru", "Ketik sekali lagi", 4, async ulang => {
      if (ulang !== baru) { pesan("PIN tidak sama"); return layarGantiPin(lama); }
      try {
        const h = await rpc("ganti_pin", { p_lama: lama, p_baru: baru });
        if (!h.ok) { pesan(h.pesan); return layarNama(); }
      } catch (e) { pesan(terjemah(e)); return layarGantiPin(lama); }
      pesan("PIN baru tersimpan", true);
      layarBeranda();
    }, () => layarGantiPin(lama));
  }, layarNama);
}


function layarBeranda() {
  modeOwner = false;
  halaman("Halo, " + staf.nama, akun.laundry, [
    el("div", { class: "card" }, el("h2", {}, "Login berhasil"), "Menu order dan kas menyusul di tahap berikutnya."),
    el("button", { class: "soft", onclick: aman(layarPilihOwner) }, "🔑 Mode Owner"),
    el("button", { onclick: aman(async () => { await rpc("keluar_staf"); await layarNama(); }) }, "Ganti orang")
  ]);
}

async function layarPilihOwner() {
  const pemilik = (await daftarStaf()).filter(s => s.aktif && s.pemilik);
  halaman("Mode Owner", "Pilih nama owner", [
    pemilik.length ? false : el("div", { class: "card" }, "Belum ada staf bertanda owner."),
    ...pemilik.map(s => el("button", { onclick: () =>
      layarPin("PIN Owner", s.nama + " · 6 angka", 6, async pin => {
        const h = await rpc("mode_owner", { p_staf: s.id, p_pin: pin });
        if (!h.ok) return pesan(h.pesan);
        layarModeOwner();
      }, layarBeranda, true) }, s.nama)),
    el("button", { class: "plain", onclick: layarBeranda }, "Kembali")
  ], true);
}

async function balikKasir() {
  modeOwner = false;
  layarBeranda();
  await rpc("balik_ke_kasir");
}

function layarModeOwner() {
  modeOwner = true; terakhirSentuh = terakhirPerpanjang = Date.now();
  halaman("Mode Owner aktif", "Balik otomatis setelah 2 menit tidak disentuh", [
    el("div", { class: "card" }, "Izin owner (diskon, batal order berbayar) aktif. Menunya menyusul."),
    el("button", { onclick: aman(balikKasir) }, "Balik ke kasir")
  ], true);
}

addEventListener("pointerdown", () => {
  if (!modeOwner) return;
  terakhirSentuh = Date.now();
  if (terakhirSentuh - terakhirPerpanjang > 20000) {
    terakhirPerpanjang = terakhirSentuh;
    rpc("perpanjang_mode_owner").catch(() => {});
  }
});

function cekNganggur() {
  if (modeOwner && Date.now() - terakhirSentuh > 120000) balikKasir().catch(() => {});
}

setInterval(cekNganggur, 5000);
addEventListener("visibilitychange", cekNganggur);