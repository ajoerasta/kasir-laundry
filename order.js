// order.js
// Modul order: simpan order, pelunasan, daftar order, ubah status, shift kasir.
// Semua operasi tulis lewat RPC. Tidak ada insert langsung ke order/order_item/pembayaran.

import { supabase } from './supabase.js';

// ============================================================
// KONSTANTA
// ============================================================

export const METODE = ['tunai', 'transfer', 'qris'];

export const STATUS_ORDER = ['masuk', 'proses', 'selesai', 'diambil', 'batal'];

// Transisi status yang diizinkan (cerminan trigger DB)
export const TRANSISI_VALID = {
  masuk: ['proses', 'batal'],
  proses: ['selesai', 'batal'],
  selesai: ['diambil'],
  diambil: [],
  batal: [],
};

// ============================================================
// UTIL: kunci idempotensi
// ============================================================

/**
 * Buat kunci idempotensi baru. Pakai SEKALI per order / per pembayaran.
 * Simpan di variabel / form state. Kalau kirim ulang (retry), pakai kunci yang sama.
 */
export function buatKunci() {
  return crypto.randomUUID();
}

// ============================================================
// UTIL: error
// ============================================================

/**
 * Ambil pesan error dari Supabase/Postgres apa adanya.
 * Error RPC datang di { error: { message, details, hint, code } }.
 */
function pesanError(error) {
  if (!error) return 'Terjadi kesalahan tidak diketahui';
  // Pesan dari raise exception di trigger/RPC ada di error.message
  return error.message || error.details || error.hint || JSON.stringify(error);
}

// ============================================================
// SHIFT KASIR (untuk tunai)
// ============================================================

/**
 * Cek apakah ada shift terbuka untuk user yang login.
 * Tabel shift: ditutup_pada null = masih terbuka.
 * Return: { ada: boolean, shift: object|null }
 */
export async function cekShiftTerbuka() {
  const { data, error } = await supabase
    .from('shift')
    .select('*')
    .is('ditutup_pada', null)
    .eq('kasir_id', supabase.auth.getUser ? (await supabase.auth.getUser()).data.user.id : undefined)
    .order('dibuka_pada', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw new Error(pesanError(error));
  return { ada: !!data, shift: data ?? null };
}

/**
 * Buka shift baru dengan modal awal.
 * RPC: buka_shift(p_modal) -> return shift
 */
export async function bukaShift(p_modal) {
  const modal = Number(p_modal);
  if (!Number.isFinite(modal) || modal < 0) {
    throw new Error('Modal awal harus angka >= 0');
  }

  const { data, error } = await supabase.rpc('buka_shift', {
    p_modal: modal,
  });

  if (error) throw new Error(pesanError(error));
  return data;
}

/**
 * Pastikan shift terbuka sebelum transaksi tunai.
 * Kalau belum ada, lempar error terstruktur supaya UI bisa minta modal awal.
 */
export async function pastikanShiftUntukTunai() {
  const { ada, shift } = await cekShiftTerbuka();
  if (!ada) {
    const err = new Error('SHIFT_BELUM_DIBUKA');
    err.code = 'SHIFT_BELUM_DIBUKA';
    err.perluModalAwal = true;
    throw err;
  }
  return shift;
}

// ============================================================
// SIMPAN ORDER
// ============================================================

/**
 * Simpan order baru + item + (opsional) pembayaran awal.
 *
 * @param {object} p
 * @param {string} p.kunci            - UUID idempotensi (buatKunci())
 * @param {Array<{layanan_id:string, qty:number}>} p.items
 * @param {string} [p.pelanggan]      - pelanggan_id (kalau pelanggan lama)
 * @param {string} [p.nama]           - nama pelanggan baru (kalau bukan pelanggan lama)
 * @param {string} [p.hp]             - hp pelanggan baru
 * @param {string} [p.alamat]         - alamat pelanggan baru
 * @param {number} [p.potong=0]       - jumlah potong
 * @param {string} [p.keterangan]     - keterangan order
 * @param {number} [p.ongkir=0]
 * @param {number} [p.diskon=0]
 * @param {number} [p.bayar=0]        - pembayaran awal (0 = belum bayar)
 * @param {string} [p.metode='tunai'] - 'tunai' | 'transfer' | 'qris'
 *
 * @returns {Promise<{id:string,no_nota:string,total:number,dibayar:number,sisa:number,tgl_janji:string|null}>}
 */
export async function simpanOrder(p) {
  // --- validasi dasar di sisi client (DB tetap validasi ulang) ---
  if (!p.kunci) throw new Error('kunci wajib diisi');
  if (!Array.isArray(p.items) || p.items.length === 0) {
    throw new Error('items wajib diisi minimal 1');
  }
  for (const it of p.items) {
    if (!it.layanan_id) throw new Error('layanan_id wajib diisi');
    if (!Number.isFinite(Number(it.qty)) || Number(it.qty) <= 0) {
      throw new Error('qty harus > 0');
    }
  }
  if (p.pelanggan && (p.nama || p.hp)) {
    throw new Error('Pilih salah satu: pelanggan lama ATAU nama+hp baru');
  }
  if (!p.pelanggan && (!p.nama || !p.hp)) {
    throw new Error('Isi pelanggan lama, atau nama + hp pelanggan baru');
  }

  const metode = p.metode ?? 'tunai';
  if (!METODE.includes(metode)) {
    throw new Error(`metode tidak valid: ${metode}`);
  }

  const bayar = Number(p.bayar ?? 0);
  if (!Number.isFinite(bayar) || bayar < 0) {
    throw new Error('bayar harus angka >= 0');
  }

  // --- tunai butuh shift terbuka ---
  // Hanya cek kalau ada pembayaran tunai (bayar > 0 dan metode tunai).
  if (bayar > 0 && metode === 'tunai') {
    await pastikanShiftUntukTunai();
  }

  // --- panggil RPC ---
  const { data, error } = await supabase.rpc('simpan_order', {
    p_kunci: p.kunci,
    p_items: p.items.map((it) => ({
      layanan_id: it.layanan_id,
      qty: Number(it.qty),
    })),
    p_pelanggan: p.pelanggan ?? null,
    p_nama: p.nama ?? null,
    p_hp: p.hp ?? null,
    p_alamat: p.alamat ?? null,
    p_potong: Number(p.potong ?? 0),
    p_keterangan: p.keterangan ?? null,
    p_ongkir: Number(p.ongkir ?? 0),
    p_diskon: Number(p.diskon ?? 0),
    p_bayar: bayar,
    p_metode: metode,
  });

  if (error) throw new Error(pesanError(error));

  // Normalisasi balasan RPC (bisa object atau array 1 baris)
  const hasil = Array.isArray(data) ? data[0] : data;
  if (!hasil) throw new Error('RPC simpan_order tidak mengembalikan data');

  return {
    id: hasil.id,
    no_nota: hasil.no_nota,
    total: Number(hasil.total),
    dibayar: Number(hasil.dibayar),
    sisa: Number(hasil.sisa),
    tgl_janji: hasil.tgl_janji ?? null,
  };
}

// ============================================================
// PELUNASAN
// ============================================================

/**
 * Tambah pembayaran (pelunasan / DP) untuk order yang sudah ada.
 *
 * @param {object} p
 * @param {string} p.kunci   - UUID idempotensi baru (buatKunci())
 * @param {string} p.order   - order_id
 * @param {number} p.jumlah  - jumlah bayar
 * @param {string} p.metode  - 'tunai' | 'transfer' | 'qris'
 *
 * @returns {Promise<{id:string,no_nota:string,total:number,dibayar:number,sisa:number,tgl_janji:string|null}>}
 */
export async function bayarOrder(p) {
  if (!p.kunci) throw new Error('kunci wajib diisi');
  if (!p.order) throw new Error('order wajib diisi');

  const jumlah = Number(p.jumlah);
  if (!Number.isFinite(jumlah) || jumlah <= 0) {
    throw new Error('jumlah harus angka > 0');
  }

  const metode = p.metode ?? 'tunai';
  if (!METODE.includes(metode)) {
    throw new Error(`metode tidak valid: ${metode}`);
  }

  // --- tunai butuh shift terbuka ---
  if (metode === 'tunai') {
    await pastikanShiftUntukTunai();
  }

  const { data, error } = await supabase.rpc('bayar_order', {
    p_kunci: p.kunci,
    p_order: p.order,
    p_jumlah: jumlah,
    p_metode: metode,
  });

  if (error) throw new Error(pesanError(error));

  const hasil = Array.isArray(data) ? data[0] : data;
  if (!hasil) throw new Error('RPC bayar_order tidak mengembalikan data');

  return {
    id: hasil.id,
    no_nota: hasil.no_nota,
    total: Number(hasil.total),
    dibayar: Number(hasil.dibayar),
    sisa: Number(hasil.sisa),
    tgl_janji: hasil.tgl_janji ?? null,
  };
}

// ============================================================
// DAFTAR ORDER (baca view)
// ============================================================

/**
 * Ambil daftar order dari view v_order_summary.
 *
 * @param {object} [opts]
 * @param {string} [opts.status]        - filter status (opsional)
 * @param {string} [opts.status_bayar]  - 'LUNAS' | 'DP' | 'BELUM BAYAR' | 'BATAL'
 * @param {string} [opts.cari]          - cari di no_nota (ilike)
 * @param {string} [opts.dari]          - tgl_masuk >= dari (ISO)
 * @param {string} [opts.sampai]        - tgl_masuk <= sampai (ISO)
 * @param {number} [opts.limit=50]
 * @param {number} [opts.offset=0]
 *
 * @returns {Promise<Array<object>>}
 */
export async function daftarOrder(opts = {}) {
  const {
    status,
    status_bayar,
    cari,
    dari,
    sampai,
    limit = 50,
    offset = 0,
  } = opts;

  let q = supabase
    .from('v_order_summary')
    .select('*')
    .order('tgl_masuk', { ascending: false })
    .range(offset, offset + limit - 1);

  if (status) q = q.eq('status', status);
  if (status_bayar) q = q.eq('status_bayar', status_bayar);
  if (cari) q = q.ilike('no_nota', `%${cari}%`);
  if (dari) q = q.gte('tgl_masuk', dari);
  if (sampai) q = q.lte('tgl_masuk', sampai);

  const { data, error } = await q;
  if (error) throw new Error(pesanError(error));
  return data ?? [];
}

/**
 * Ambil satu order dari view berdasarkan id.
 */
export async function ambilOrder(id) {
  if (!id) throw new Error('id wajib diisi');
  const { data, error } = await supabase
    .from('v_order_summary')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (error) throw new Error(pesanError(error));
  return data ?? null;
}

// ============================================================
// UBAH STATUS
// ============================================================

/**
 * Ubah status order. Hanya update kolom status dan alasan_batal.
 * Transisi divalidasi juga oleh trigger DB; di sini kita cek duluan
 * supaya pesan error lebih ramah.
 *
 * @param {object} p
 * @param {string} p.id           - order_id
 * @param {string} p.status       - status baru
 * @param {string} [p.alasan_batal] - wajib kalau status = 'batal'
 * @param {string} [p.status_lama]  - opsional, untuk validasi transisi di client
 *
 * @returns {Promise<object>} baris order terbaru (dari view)
 */
export async function ubahStatus(p) {
  if (!p.id) throw new Error('id wajib diisi');
  if (!STATUS_ORDER.includes(p.status)) {
    throw new Error(`status tidak valid: ${p.status}`);
  }

  // Validasi transisi di client kalau status_lama diberikan
  if (p.status_lama) {
    const boleh = TRANSISI_VALID[p.status_lama] ?? [];
    if (!boleh.includes(p.status)) {
      throw new Error(
        `Transisi status tidak valid: ${p.status_lama} -> ${p.status}`
      );
    }
  }

  if (p.status === 'batal') {
    if (!p.alasan_batal || !String(p.alasan_batal).trim()) {
      throw new Error('alasan_batal wajib diisi saat batal');
    }
  }

  // Hanya kirim kolom status dan alasan_batal.
  // Kolom lain tidak disentuh; trigger DB menjaga total/kasir/diskon/ongkir.
  const patch = { status: p.status };
  if (p.status === 'batal') {
    patch.alasan_batal = String(p.alasan_batal).trim();
  } else {
    // kalau bukan batal, jangan ubah alasan_batal (biarkan null / nilai lama)
  }

  const { data, error } = await supabase
    .from('order')
    .update(patch)
    .eq('id', p.id)
    .select('id,status,alasan_batal')
    .maybeSingle();

  if (error) throw new Error(pesanError(error));
  if (!data) throw new Error('Order tidak ditemukan atau tidak boleh diubah');

  // Kembalikan baris view terbaru supaya pemanggil dapat total/sisa/status_bayar
  return ambilOrder(p.id);
}

// ============================================================
// HELPER: alur tunai dengan modal awal
// ============================================================

/**
 * Bungkus operasi yang butuh shift terbuka.
 * Kalau SHIFT_BELUM_DIBUKA, panggil callback untuk minta modal awal,
 * lalu buka shift, lalu ulangi operasi.
 *
 * Contoh pemakaian:
 *   await denganShiftTerbuka(async () => {
 *     return await simpanOrder({ ..., metode: 'tunai', bayar: 50000 });
 *   }, async () => {
 *     const modal = await tanyaModalAwal(); // UI
 *     return await bukaShift(modal);
 *   });
 */
export async function denganShiftTerbuka(operasi, mintaModalAwal) {
  try {
    return await operasi();
  } catch (e) {
    if (e && e.code === 'SHIFT_BELUM_DIBUKA') {
      const modal = await mintaModalAwal();
      await bukaShift(modal);
      return await operasi();
    }
    throw e;
  }
}

// ============================================================
// EXPORT DEFAULT (opsional, biar gampang import)
// ============================================================

export default {
  METODE,
  STATUS_ORDER,
  TRANSISI_VALID,
  buatKunci,
  cekShiftTerbuka,
  bukaShift,
  pastikanShiftUntukTunai,
  simpanOrder,
  bayarOrder,
  daftarOrder,
  ambilOrder,
  ubahStatus,
  denganShiftTerbuka,
};