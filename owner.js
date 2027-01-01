"use strict";

// ---------- DASHBOARD (layar pertama owner) ----------
const TAHAP = { masuk: "Antri", proses: "Diproses", selesai: "Siap diambil" };
const sudahLama = t => {
  const hari = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5);
  return hari <= 0 ? "masuk hari ini" : "masuk " + hari + " hari lalu";
};

async function layarOwner() {
  const mulai = new Date(); mulai.setHours(0, 0, 0, 0);
  const dari = mulai.toISOString();
  const [order, bayar, keluar, semua] = await Promise.all([
    semuaBaris(() => sb.from("v_order_summary").select("total").gte("tgl_masuk", dari).neq("status", "batal").order("id")),
    semuaBaris(() => sb.from("pembayaran").select("jumlah,metode").gte("waktu", dari).order("id")),
    semuaBaris(() => sb.from("pengeluaran").select("jumlah").gte("dibuat_pada", dari).is("batal_pada", null).order("id")),
    semuaBaris(() => sb.from("v_order_summary").select("no_nota,nama_pelanggan,status,sisa,total,tgl_masuk")
      .neq("status", "batal").order("tgl_masuk"))
  ]);
  const [kartuAturan, kartuLaci, kartuBatal, kartuDraf] = await Promise.all(
    [kartuPromo(), kartuKas(), kartuOrderBatal(), kartuDrafBatal()]);
  const aktif = semua.filter(o => o.status !== "diambil");   // paling lama di atas
  const utang = semua.filter(o => o.sisa > 0);
  const menu = (teks, buka) => el("button", { class: "soft", onclick: aman(buka) }, teks);

  halaman(akun.laundry, "Dashboard owner", [
    el("div", { class: "hero" },
      el("small", {}, "Uang masuk hari ini"),
      el("b", {}, rupiah(jumlahkan(bayar))),
      el("small", {}, ["tunai", "transfer", "qris"].map(m =>
        NAMA_METODE[m] + " " + rupiah(jumlahkan(bayar.filter(b => b.metode === m)))).join(" · "))),
    kartuAturan,
    el("div", { class: "card" }, el("h2", {}, "Penjualan hari ini"),
      barisNilai("Jumlah order", String(order.length)),
      barisNilai("Nilai penjualan", rupiah(jumlahkan(order, "total"))),
      barisNilai("Pengeluaran", rupiah(jumlahkan(keluar))),
      barisNilai("Belum lunas (semua)", rupiah(jumlahkan(utang, "sisa")), utang.length + " order")),
    el("div", { class: "card" }, el("h2", {}, "Progres cucian"),
      el("div", { class: "tahap" }, ...Object.entries(TAHAP).map(([kode, teks]) =>
        el("div", {}, el("b", {}, String(aktif.filter(o => o.status === kode).length)), el("small", {}, teks)))),
      aktif.length ? false : "Tidak ada cucian yang sedang jalan.",
      ...aktif.slice(0, 20).map(o => barisNilai(o.nama_pelanggan || o.no_nota, TAHAP[o.status] || o.status,
        o.no_nota + " · " + sudahLama(o.tgl_masuk) + (o.sisa > 0 ? " · sisa " + rupiah(o.sisa) : ""))),
      aktif.length > 20 ? el("small", {}, "+" + (aktif.length - 20) + " order lainnya") : false),
    kartuLaci,
    kartuDraf, kartuBatal,
    el("div", { class: "menu-owner" },
      menu("📋 Daftar order", () => layarOwnerOrder()),
      menu("👥 Karyawan", layarPegawai), menu("🧺 Layanan & harga", () => layarLayanan()),
      menu("🏷️ Diskon & promo", layarPromo), menu("📊 Rekap", () => layarRekap()), menu("🧾 Pengaturan nota", layarAturNota)),
    el("button", { onclick: aman(layarOwner) }, "🔄 Muat ulang angka"),
    tombolKeluarAkun()
  ], true);
}

// ---------- KARYAWAN ----------
async function layarPegawai() {
  const semua = await daftarStaf();
  const nama = el("input", { type: "text", required: true, maxlength: 30, autocomplete: "off" });
  const inputPin = n => el("input", { type: "password", inputmode: "numeric", pattern: "[0-9]{" + n + "}",
    maxlength: n, required: true, autocomplete: "new-password" });
  const pin = inputPin(4), pinOwner = inputPin(6);
  pinOwner.required = false;
  const kotakPinOwner = el("div", { style: "display:none" }, el("label", {}, "PIN owner (6 angka)"), pinOwner);
  const cek = el("input", { type: "checkbox", onchange: () => {
    kotakPinOwner.style.display = cek.checked ? "block" : "none";
    pinOwner.required = cek.checked;
  } });

  halaman("Karyawan", akun.laundry, [
    el("div", { class: "card" }, el("h2", {}, "Daftar pegawai"),
      semua.length ? false : "Belum ada. Tambahkan di bawah.",
      ...semua.map(s => el("div", { class: "row" },
        el("div", {}, s.nama + (s.pemilik ? " 👑" : ""),
          el("small", {}, !s.aktif ? "Nonaktif" : s.wajib_ganti ? "Belum ganti PIN" : "Aktif")),
        el("button", { class: "soft", onclick: () => layarResetPin(s) }, "Reset PIN"),
        el("button", { class: "soft", onclick: aman(async () => {
          if (s.aktif && !confirm("Nonaktifkan " + s.nama + "?")) return;
          await rpc("owner_set_aktif", { p_staf: s.id, p_aktif: !s.aktif });
          await layarPegawai();
        }) }, s.aktif ? "Matikan" : "Aktifkan")))),
    el("form", { class: "card", onsubmit: aman(async () => {
      await rpc("owner_buat_staf", { p_nama: nama.value.trim(), p_pin: pin.value,
        p_pemilik: cek.checked, p_pin_owner: cek.checked ? pinOwner.value : null });
      pesan("Pegawai ditambahkan", true);
      await layarPegawai();
    }) }, el("h2", {}, "Tambah pegawai"),
      el("label", {}, "Nama"), nama, el("label", {}, "PIN awal (4 angka)"), pin,
      el("label", {}, cek, "Orang ini owner"), kotakPinOwner,
      el("button", { type: "submit" }, "Simpan")),
    el("button", { class: "plain", onclick: aman(layarOwner) }, "Kembali")
  ], true);
}

// [nama, harga, satuan, paket, lama_jam]
const CONTOH = [
  ["Cuci Setrika", 7000, "kg", "reguler", 48], ["Cuci Kering Lipat", 5000, "kg", "reguler", 48],
  ["Setrika Saja", 4000, "kg", "reguler", 48], ["Bed Cover", 25000, "pcs", "reguler", 72],
  ["Selimut", 15000, "pcs", "reguler", 72], ["Sprei", 10000, "pcs", "reguler", 48],
  ["Sepatu", 25000, "pcs", "reguler", 72], ["Boneka", 15000, "pcs", "reguler", 72],
  ["Cuci Setrika", 12000, "kg", "express", 24], ["Cuci Kering Lipat", 9000, "kg", "express", 24],
  ["Setrika Saja", 7000, "kg", "express", 24], ["Bed Cover", 40000, "pcs", "express", 24]
];

const rupiah = n => "Rp" + n.toLocaleString("id-ID");
const lamanya = j => j % 24 === 0 ? j / 24 + " hari" : j + " jam";

async function cek(q) { const { error } = await q; if (error) throw error; }

async function layarLayanan(ubah) {
  const { data, error } = await sb.from("layanan")
    .select("id,nama,harga,satuan,paket,lama_jam,aktif").order("nama");
  if (error) throw error;
  const nama = el("input", { type: "text", required: true, maxlength: 40, value: ubah?.nama });
  const angka = (v, min) => el("input", { type: "number", inputmode: "numeric", required: true, min, step: 1, value: v });
  const harga = angka(ubah?.harga, 0), lama = angka(ubah?.lama_jam ?? 48, 1);
  const pilih = (nilai, opsi) => {
    const x = el("select", {}, ...opsi.map(([v, t]) => el("option", { value: v }, t)));
    x.value = nilai; return x;
  };
  const satuan = pilih(ubah?.satuan || "kg", [["kg", "Per kg"], ["pcs", "Per pcs"]]);
  const paket = pilih(ubah?.paket || "reguler", [["reguler", "Reguler"], ["express", "Express"]]);

  const daftar = p => {
    const isi = data.filter(l => l.paket === p);
    return isi.length > 0 && el("div", { class: "card" },
      el("h2", {}, p === "express" ? "⚡ Express" : "Reguler"),
      ...isi.map(l => el("div", { class: "row" },
        el("div", {}, l.nama, el("small", {},
          rupiah(l.harga) + "/" + l.satuan + " · " + lamanya(l.lama_jam) + (l.aktif ? "" : " · Nonaktif"))),
        el("button", { class: "soft", onclick: aman(() => layarLayanan(l)) }, "Ubah"),
        el("button", { class: "soft", onclick: aman(async () => {
          await cek(sb.from("layanan").update({ aktif: !l.aktif }).eq("id", l.id));
          await layarLayanan();
        }) }, l.aktif ? "Matikan" : "Aktifkan"))));
  };
  const form = el("form", { class: "card", onsubmit: aman(async () => {
    const isi = { nama: nama.value.trim(), harga: Number(harga.value), satuan: satuan.value,
      paket: paket.value, lama_jam: Number(lama.value) };
    if (!isi.nama) return pesan("Nama layanan kosong");
    await cek(ubah ? sb.from("layanan").update(isi).eq("id", ubah.id)
      : sb.from("layanan").insert({ ...isi, laundry_id: akun.laundry_id }));
    pesan("Tersimpan", true);
    await layarLayanan();
  }) }, el("h2", {}, ubah ? "Ubah layanan" : "Tambah layanan"),
    el("label", {}, "Nama"), nama, el("label", {}, "Harga (Rp)"), harga,
    el("label", {}, "Satuan"), satuan, el("label", {}, "Paket"), paket,
    el("label", {}, "Lama selesai (jam, 1 hari = 24)"), lama,
    el("button", { type: "submit" }, "Simpan"),
    ubah && el("button", { type: "button", class: "plain", onclick: aman(() => layarLayanan()) }, "Batal ubah"));

  halaman("Layanan & harga", akun.laundry, [
    ubah && form,
    data.length === 0 && el("div", { class: "card" }, "Belum ada layanan.",
      el("button", { onclick: aman(async () => {
        await cek(sb.from("layanan").insert(CONTOH.map(([nama, harga, satuan, paket, lama_jam]) =>
          ({ laundry_id: akun.laundry_id, nama, harga, satuan, paket, lama_jam }))));
        await layarLayanan();
      }) }, "Isi daftar harga contoh")),
    daftar("reguler"), daftar("express"),
    !ubah && form,
    el("button", { class: "plain", onclick: aman(layarOwner) }, "Kembali")
  ], true);
}

function layarResetPin(s) {
  layarPin("Reset PIN", "PIN sementara untuk " + s.nama, 4, async pin => {
    await rpc("owner_reset_pin", { p_staf: s.id, p_pin: pin });
    pesan("PIN direset. Wajib diganti saat masuk.", true);
    await layarPegawai();
  }, layarPegawai, true);
}