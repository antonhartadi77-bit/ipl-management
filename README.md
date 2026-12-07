# IPL Management — Online Website

Website pendataan pembayaran IPL dengan login admin dan warga, database Supabase, verifikasi transfer, dan rekap tagihan.

## Aturan iuran
- Uang sampah: Rp18.000
- Security: Rp27.000
- Kas: Rp5.000
- Rukem: Rp5.000
- **Total: Rp55.000 per rumah per bulan**

## 1. Siapkan Supabase
1. Buat project di https://supabase.com/
2. Buka **SQL Editor** lalu jalankan seluruh isi `supabase-schema.sql`.
3. Buka **Project Settings → API**. Salin Project URL dan `anon` / publishable key.
4. Di Authentication → Providers, aktifkan Email. Untuk uji coba, email confirmation dapat dimatikan sementara; untuk penggunaan sungguhan sebaiknya aktifkan kembali.

## 2. Jalankan di komputer
1. Install Node.js versi LTS dari https://nodejs.org/
2. Extract ZIP ini.
3. Buka terminal di folder project, jalankan `npm install`.
4. Salin `.env.local.example` menjadi `.env.local`.
5. Isi:
   - `NEXT_PUBLIC_SUPABASE_URL` = Project URL Supabase
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = anon / publishable key Supabase
6. Jalankan `npm run dev`, lalu buka http://localhost:3000

## 3. Buat akun admin
1. Daftar akun lewat halaman website.
2. Di Supabase → SQL Editor, jalankan perintah ini (ganti email dan nama):
```sql
update public.profiles
set role = 'admin', full_name = 'Nama Bendahara'
where id = (select id from auth.users where email = 'admin@email.com');
```
3. Keluar lalu masuk kembali.

## 4. Hubungkan akun warga ke rumah
1. Warga mendaftar akun menggunakan email masing-masing.
2. Admin jalankan SQL berikut, ganti email dan nomor rumah:
```sql
update public.profiles
set home_id = (select id from public.homes where house_number = 'A-01')
where id = (select id from auth.users where email = 'warga@email.com');
```
3. Satu akun warga ditautkan ke satu rumah. Satu rumah mendapat satu tagihan per bulan.

## 5. Deploy online ke Vercel
1. Buat akun GitHub dan Vercel.
2. Buat repository GitHub baru, upload seluruh isi folder project ini.
3. Di Vercel pilih **Add New → Project**, import repository tadi.
4. Di bagian Environment Variables tambahkan:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
5. Klik Deploy. Vercel akan memberikan alamat website `*.vercel.app`.
6. Jika memakai email confirmation, tambahkan domain Vercel di Supabase → Authentication → URL Configuration → Redirect URLs / Site URL sesuai panduan Supabase.

## Catatan penting sebelum dipakai sungguhan
- Website ini adalah fondasi MVP. Uji dengan akun admin dan warga terpisah sebelum mengundang seluruh warga.
- Pembayaran transfer belum terhubung otomatis ke bank/payment gateway. Warga mengisi nomor referensi/keterangan transfer, admin memeriksa mutasi bank lalu menekan Verifikasi.
- Nomor rekening pada halaman warga belum ditampilkan sebagai rekening asli. Tambahkan rekening resmi pengelola setelah dipastikan benar.
- Jangan pernah memasukkan `service_role` key ke frontend atau membagikannya ke publik. Gunakan hanya anon/publishable key; keamanan data diatur oleh Row Level Security.
- Untuk pemakaian produksi, sebaiknya tambahkan upload bukti transfer ke Supabase Storage, audit log, backup, dan kebijakan pengelolaan akun.
