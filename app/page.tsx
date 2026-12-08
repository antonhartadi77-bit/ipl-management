
"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";

type Profile = {
  id: string;
  full_name: string;
  role: "admin" | "resident";
  home_id: string | null;
};

type Home = {
  id: string;
  house_number: string;
  resident_name: string;
};

type Bill = {
  id: string;
  home_id: string;
  period: string;
  amount: number;
  status: "unpaid" | "pending" | "paid";
  paid_at: string | null;
  homes?: Home;
};

type Payment = {
  id: string;
  bill_id: string;
  transfer_reference: string;
  proof_path: string | null;
  proof_url?: string | null;
  status: string;
  created_at: string;
  payment_method?: "transfer" | "cash";
  recorded_by?: string | null;
  bills?: Bill;
};

const money = (n: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0
  }).format(n);

const periodLabel = (p: string) => {
  const [y, m] = p.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("id-ID", {
    month: "long",
    year: "numeric"
  });
};

export default function HomePage() {
  const [session, setSession] = useState<any>(null);
  const [profile, setProfile] = useState<Profile | null>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [isSignup, setIsSignup] = useState(false);

  const [homes, setHomes] = useState<Home[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);

  const [newHouse, setNewHouse] = useState("");
  const [newResident, setNewResident] = useState("");

  const [period, setPeriod] = useState(
    new Date().toISOString().slice(0, 7)
  );

  const [transferRef, setTransferRef] = useState<Record<string, string>>({});
  const [paymentFiles, setPaymentFiles] = useState<Record<string, File | null>>({});

  // ADMIN MANUAL PAYMENT STATE
  const [manualBillId, setManualBillId] = useState("");
  const [manualMethod, setManualMethod] = useState<"transfer" | "cash">("cash");
  const [manualNote, setManualNote] = useState("");

  const [filter, setFilter] = useState("all");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);

  // AUTH SESSION
  useEffect(() => {
    if (!supabase) return;

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, next) => setSession(next)
    );

    return () => listener.subscription.unsubscribe();
  }, []);

  // LOAD DATA WHEN SESSION CHANGES
  useEffect(() => {
    if (session?.user) {
      loadData();
    } else {
      setProfile(null);
      setHomes([]);
      setBills([]);
      setPayments([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  // LOAD DATA
  async function loadData() {
    const client = supabase;

    if (!client || !session?.user) return;

    setLoading(true);

    try {
      const [
        { data: p },
        { data: h },
        { data: b },
        { data: pay }
      ] = await Promise.all([
        client
          .from("profiles")
          .select("*")
          .eq("id", session.user.id)
          .single(),

        client
          .from("homes")
          .select("*")
          .order("house_number"),

        client
          .from("bills")
          .select("*, homes(*)")
          .order("period", { ascending: false }),

        client
          .from("payments")
          .select("*, bills(*, homes(*))")
          .order("created_at", { ascending: false })
      ]);

      setProfile(p as Profile | null);
      setHomes((h || []) as Home[]);
      setBills((b || []) as Bill[]);

      const paymentRows = (pay || []) as Payment[];

      const paymentsWithProof = await Promise.all(
        paymentRows.map(async (payment) => {
          if (!payment.proof_path) {
            return {
              ...payment,
              proof_url: null
            };
          }

          const { data } = await client.storage
            .from("payment-proofs")
            .createSignedUrl(payment.proof_path, 600);

          return {
            ...payment,
            proof_url: data?.signedUrl || null
          };
        })
      );

      setPayments(paymentsWithProof);
    } catch (error) {
      console.error("Gagal memuat data:", error);
      setNotice("Gagal memuat data. Silakan coba kembali.");
    } finally {
      setLoading(false);
    }
  }

  // LOGIN / REGISTER
  async function authSubmit(e: FormEvent) {
    e.preventDefault();

    const client = supabase;
    if (!client) return;

    setNotice("");
    setLoading(true);

    if (isSignup) {
      const { error } = await client.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: fullName }
        }
      });

      setNotice(
        error
          ? error.message
          : "Pendaftaran berhasil. Jika konfirmasi email aktif, cek email untuk verifikasi. Admin perlu menghubungkan akun ke nomor rumah."
      );
    } else {
      const { error } = await client.auth.signInWithPassword({
        email,
        password
      });

      if (error) setNotice(error.message);
    }

    setLoading(false);
  }

  // ADD HOME
  async function addHome(e: FormEvent) {
    e.preventDefault();

    const client = supabase;
    if (!client) return;

    const { error } = await client.from("homes").insert({
      house_number: newHouse.trim().toUpperCase(),
      resident_name: newResident.trim()
    });

    setNotice(
      error ? error.message : "Data rumah berhasil ditambahkan."
    );

    if (!error) {
      setNewHouse("");
      setNewResident("");
      await loadData();
    }
  }

  // GENERATE MONTHLY BILLS
  async function generateBills() {
    const client = supabase;
    if (!client) return;

    setLoading(true);
    setNotice("");

    const rows = homes.map((h) => ({
      home_id: h.id,
      period,
      amount: 55000
    }));

    const { error } = await client
      .from("bills")
      .upsert(rows, {
        onConflict: "home_id,period",
        ignoreDuplicates: true
      });

    setNotice(
      error
        ? error.message
        : `Tagihan ${periodLabel(period)} berhasil dibuat untuk ${homes.length} rumah (tagihan yang sudah ada tidak digandakan).`
    );

    await loadData();
    setLoading(false);
  }

  // RESIDENT SUBMITS PAYMENT
  async function submitTransfer(bill: Bill) {
    const client = supabase;
    if (!client || !session?.user) return;

    const ref = (transferRef[bill.id] || "").trim();
    const file = paymentFiles[bill.id];

    if (!ref) {
      setNotice("Isi nomor referensi transfer terlebih dahulu.");
      return;
    }

    if (!file) {
      setNotice("Pilih bukti pembayaran terlebih dahulu.");
      return;
    }

    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "application/pdf"
    ];

    if (!allowedTypes.includes(file.type)) {
      setNotice("File harus berupa JPG, PNG, atau PDF.");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setNotice("Ukuran file maksimal 5 MB.");
      return;
    }

    setLoading(true);
    setNotice("");

    try {
      const extension =
        file.type === "image/jpeg"
          ? "jpg"
          : file.type === "image/png"
            ? "png"
            : "pdf";

      const path =
        `${session.user.id}/${bill.id}/${crypto.randomUUID()}.${extension}`;

      const { error: uploadError } = await client.storage
        .from("payment-proofs")
        .upload(path, file, {
          contentType: file.type,
          upsert: false
        });

      if (uploadError) {
        setNotice("Upload bukti gagal: " + uploadError.message);
        return;
      }

      const { error } = await client.rpc("submit_ipl_payment", {
        p_bill_id: bill.id,
        p_transfer_reference: ref,
        p_proof_path: path
      });

      if (error) {
        setNotice("Konfirmasi gagal: " + error.message);
        return;
      }

      setNotice(
        "Bukti pembayaran berhasil dikirim. Menunggu verifikasi admin."
      );

      setTransferRef((prev) => ({
        ...prev,
        [bill.id]: ""
      }));

      setPaymentFiles((prev) => ({
        ...prev,
        [bill.id]: null
      }));

      await loadData();
    } catch (error) {
      console.error(error);
      setNotice("Terjadi kesalahan saat mengirim pembayaran.");
    } finally {
      setLoading(false);
    }
  }

  // ADMIN VERIFIES PAYMENT
  async function verifyPayment(payment: Payment) {
    const client = supabase;
    if (!client) return;

    setLoading(true);

    try {
      const { error: pError } = await client
        .from("payments")
        .update({ status: "verified" })
        .eq("id", payment.id)
        .eq("status", "pending");

      if (pError) {
        setNotice(pError.message);
        return;
      }

      const { error } = await client
        .from("bills")
        .update({
          status: "paid",
          paid_at: new Date().toISOString()
        })
        .eq("id", payment.bill_id);

      setNotice(
        error
          ? error.message
          : "Pembayaran berhasil diverifikasi."
      );

      await loadData();
    } finally {
      setLoading(false);
    }
  }

  // ADMIN REJECTS PAYMENT
  async function rejectPayment(payment: Payment) {
    const client = supabase;
    if (!client) return;

    setLoading(true);

    try {
      const { error } = await client
        .from("payments")
        .update({ status: "rejected" })
        .eq("id", payment.id)
        .eq("status", "pending");

      if (!error) {
        await client
          .from("bills")
          .update({ status: "unpaid" })
          .eq("id", payment.bill_id);
      }

      setNotice(
        error
          ? error.message
          : "Konfirmasi ditolak. Tagihan kembali belum dibayar."
      );

      await loadData();
    } finally {
      setLoading(false);
    }
  }

  // ADMIN RECORDS MANUAL PAYMENT
  async function recordManualPayment(e: FormEvent) {
    e.preventDefault();

    const client = supabase;

    if (!client || !manualBillId) {
      setNotice("Pilih tagihan warga terlebih dahulu.");
      return;
    }

    setLoading(true);
    setNotice("");

    try {
      const { error } = await client.rpc("record_admin_ipl_payment", {
        p_bill_id: manualBillId,
        p_payment_method: manualMethod,
        p_note: manualNote.trim() || null
      });

      if (error) {
        setNotice("Gagal mencatat pembayaran: " + error.message);
        return;
      }

      setNotice(
        "Pembayaran berhasil dicatat. Status tagihan sekarang LUNAS."
      );

      setManualBillId("");
      setManualMethod("cash");
      setManualNote("");

      await loadData();
    } catch (error) {
      console.error(error);
      setNotice("Terjadi kesalahan saat mencatat pembayaran.");
    } finally {
      setLoading(false);
    }
  }

  // SIGN OUT
  async function signOut() {
    await supabase?.auth.signOut();
  }

  // FILTER AND SUMMARY
  const visibleBills = useMemo(
    () =>
      bills.filter(
        (b) => filter === "all" || b.status === filter
      ),
    [bills, filter]
  );

  const paid = bills.filter((b) => b.status === "paid");
  const pending = bills.filter((b) => b.status === "pending");
  const unpaid = bills.filter((b) => b.status === "unpaid");

  const totalReceived = paid.reduce(
    (sum, b) => sum + b.amount,
    0
  );

  const myBills = bills.filter(
    (b) => b.home_id === profile?.home_id
  );

  const verifiedPayments = payments.filter(
    (p) => p.status === "verified"
  );

  const unpaidBills = bills.filter(
    (b) => b.status === "unpaid"
  );

  // SUPABASE CONFIGURATION CHECK
  if (!supabase) {
    return (
      <main className="shell">
        <section className="config card">
          <div className="brand-mark">IPL</div>
          <p className="eyebrow">Cluster Celesta</p>
          <h1>Website siap dikonfigurasi</h1>
          <p className="muted">
            Hubungkan project Supabase terlebih dahulu agar login,
            data warga, dan pembayaran tersimpan online.
          </p>
          <ol>
            <li>Buat project Supabase.</li>
            <li>Salin URL project dan anon key ke file .env.local.</li>
            <li>Jalankan SQL dari file supabase-schema.sql.</li>
            <li>Deploy project ini ke Vercel.</li>
          </ol>
          <p className="hint">
            Panduan lengkap ada di README.md dalam paket project.
          </p>
        </section>
      </main>
    );
  }

  // LOGIN PAGE
  if (!session) {
    return (
      <main className="auth-wrap">
        <section className="auth-card card">
          <div className="brand-mark">IPL</div>
          <p className="eyebrow">RESIDENTIAL PAYMENT SYSTEM</p>

          <h1>
            {isSignup
              ? "Buat akun warga"
              : "Selamat datang kembali"}
          </h1>

          <p className="muted">
            Kelola dan pantau iuran lingkungan dalam satu tempat.
          </p>

          <form onSubmit={authSubmit} className="stack">
            {isSignup && (
              <label>
                Nama lengkap
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nama sesuai data rumah"
                />
              </label>
            )}

            <label>
              Email
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nama@email.com"
              />
            </label>

            <label>
              Password
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimal 6 karakter"
              />
            </label>

            <button className="primary" disabled={loading}>
              {loading
                ? "Memproses..."
                : isSignup
                  ? "Daftar akun"
                  : "Masuk"}
            </button>
          </form>

          <button
            className="link-button"
            onClick={() => {
              setIsSignup(!isSignup);
              setNotice("");
            }}
          >
            {isSignup
              ? "Sudah punya akun? Masuk"
              : "Belum punya akun? Daftar warga"}
          </button>

          {notice && <p className="notice">{notice}</p>}
        </section>
      </main>
    );
  }

  // PROFILE LOADING
  if (!profile) {
    return (
      <main className="shell">
        <section className="card config">
          <h2>Menyiapkan akun...</h2>
          <p className="muted">
            Jika halaman ini tidak berubah, minta admin memeriksa
            profil akun di database.
          </p>
          <button className="secondary" onClick={loadData}>
            Coba lagi
          </button>
          <button className="link-button" onClick={signOut}>
            Keluar
          </button>
        </section>
      </main>
    );
  }

  const isAdmin = profile.role === "admin";

  return (
    <main className="shell">
      {/* HEADER */}
      <header className="topbar">
        <div className="brand">
          <img
            src="/celestalogo.png"
            alt="Logo Cluster Celesta"
            className="brand-mark small"
            style={{
              width: "42px",
              height: "42px",
              objectFit: "contain"
            }}
          />

          <div>
            <strong>Cluster Celesta</strong>
            <span>Residential Payment System</span>
          </div>
        </div>

        <div className="user-area">
          <span className="role-pill">
            {isAdmin ? "ADMIN" : "WARGA"}
          </span>
          <button className="ghost" onClick={signOut}>
            Keluar
          </button>
        </div>
      </header>

      {/* WELCOME */}
      <section className="welcome">
        <div>
          <p className="eyebrow">
            DASHBOARD {isAdmin ? "PENGELOLA" : "WARGA"}
          </p>

          <h1>
            Halo,{" "}
            {profile.full_name ||
              session.user.email?.split("@")[0]}{" "}
            👋
          </h1>

          <p className="muted">
            {isAdmin
              ? "Pantau pembayaran dan kelola tagihan IPL perumahan."
              : "Lihat tagihan dan status pembayaran rumah Anda."}
          </p>
        </div>

        <div className="period-chip">
          {periodLabel(period)}
        </div>
      </section>

      {notice && (
        <div className="notice">
          {notice}
          <button onClick={() => setNotice("")}>×</button>
        </div>
      )}

      {/* ADMIN DASHBOARD */}
      {isAdmin ? (
        <>
          <section className="stats-grid">
            <Stat
              title="Total rumah"
              value={String(homes.length)}
              note="Terdaftar"
            />

            <Stat
              title="Sudah lunas"
              value={String(paid.length)}
              note={money(totalReceived)}
            />

            <Stat
              title="Menunggu verifikasi"
              value={String(pending.length)}
              note="Perlu diperiksa"
            />

            <Stat
              title="Belum bayar"
              value={String(unpaid.length)}
              note={money(
                unpaid.reduce((s, b) => s + b.amount, 0)
              )}
            />
          </section>

          {/* GENERATE BILLS */}
          <section className="card section-card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">TAGIHAN BULANAN</p>
                <h2>Buat tagihan IPL</h2>
                <p className="muted">
                  Satu tagihan Rp55.000 untuk setiap rumah per bulan.
                </p>
              </div>
            </div>

            <div className="inline-form">
              <label>
                Periode tagihan
                <input
                  type="month"
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                />
              </label>

              <button
                className="primary"
                onClick={generateBills}
                disabled={loading || homes.length === 0}
              >
                Buat tagihan semua rumah
              </button>
            </div>

            <div className="breakdown">
              <span>Uang sampah <b>Rp18.000</b></span>
              <span>Security <b>Rp27.000</b></span>
              <span>Kas <b>Rp5.000</b></span>
              <span>Rukem <b>Rp5.000</b></span>
              <strong>Total <b>Rp55.000</b></strong>
            </div>
          </section>

          {/* ADMIN MANUAL PAYMENT */}
          <section className="card section-card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">PEMBAYARAN WARGA</p>
                <h2>Catat pembayaran manual</h2>
                <p className="muted">
                  Catat pembayaran warga yang dilaporkan langsung kepada admin.
                </p>
              </div>
            </div>

            <form
              className="stack compact"
              onSubmit={recordManualPayment}
            >
              <label>
                Pilih warga dan tagihan
                <select
                  required
                  value={manualBillId}
                  onChange={(e) => setManualBillId(e.target.value)}
                >
                  <option value="">
                    -- Pilih warga / nomor rumah --
                  </option>

                  {unpaidBills.map((b) => {
                    const home = homes.find(
                      (h) => h.id === b.home_id
                    );

                    return (
                      <option key={b.id} value={b.id}>
                        {home?.house_number || "Rumah"} -{" "}
                        {home?.resident_name || "Tanpa nama"} -{" "}
                        {periodLabel(b.period)} - {money(b.amount)}
                      </option>
                    );
                  })}
                </select>
              </label>

              <label>
                Metode pembayaran
                <select
                  value={manualMethod}
                  onChange={(e) =>
                    setManualMethod(
                      e.target.value as "transfer" | "cash"
                    )
                  }
                >
                  <option value="cash">Tunai</option>
                  <option value="transfer">Transfer</option>
                </select>
              </label>

              <label>
                Keterangan pembayaran (opsional)
                <input
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                  placeholder="Contoh: Diterima dari pemilik rumah"
                />
              </label>

              <button
                className="primary"
                type="submit"
                disabled={loading || !manualBillId}
              >
                {loading
                  ? "Menyimpan..."
                  : "Catat & Tandai Lunas"}
              </button>

              {unpaidBills.length === 0 && (
                <p className="muted">
                  Tidak ada tagihan yang belum dibayar saat ini.
                </p>
              )}
            </form>
          </section>

          {/* PAYMENT HISTORY */}
          <section className="card section-card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">RIWAYAT</p>
                <h2>Pembayaran berhasil dicatat</h2>
              </div>

              <span className="count">
                {verifiedPayments.length} pembayaran
              </span>
            </div>

            <div className="simple-list">
              {verifiedPayments.slice(0, 10).map((p) => (
                <div className="list-row" key={p.id}>
                  <div>
                    <b>
                      {p.bills?.homes?.house_number || "Rumah"} ·{" "}
                      {p.bills?.homes?.resident_name || "Warga"}
                    </b>

                    <span>
                      {p.bills?.period
                        ? periodLabel(p.bills.period)
                        : "Tagihan IPL"}
                      {" · "}
                      {p.payment_method === "cash"
                        ? "Tunai"
                        : "Transfer"}
                    </span>

                    <span>{p.transfer_reference}</span>
                  </div>

                  <span className="status paid">Lunas</span>
                </div>
              ))}

              {verifiedPayments.length === 0 && (
                <p className="muted empty">
                  Belum ada riwayat pembayaran terverifikasi.
                </p>
              )}
            </div>
          </section>

          <section className="content-grid">
            {/* HOME MANAGEMENT */}
            <section className="card section-card">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">PENDATAAN</p>
                  <h2>Data rumah</h2>
                </div>

                <span className="count">
                  {homes.length} rumah
                </span>
              </div>

              <form
                className="stack compact"
                onSubmit={addHome}
              >
                <label>
                  Nomor rumah
                  <input
                    required
                    value={newHouse}
                    onChange={(e) => setNewHouse(e.target.value)}
                    placeholder="Contoh A-01"
                  />
                </label>

                <label>
                  Nama warga
                  <input
                    required
                    value={newResident}
                    onChange={(e) => setNewResident(e.target.value)}
                    placeholder="Nama pemilik / penghuni"
                  />
                </label>

                <button className="secondary">
                  + Tambah rumah
                </button>
              </form>

              <div className="simple-list">
                {homes.map((h) => (
                  <div className="list-row" key={h.id}>
                    <div>
                      <b>{h.house_number}</b>
                      <span>{h.resident_name}</span>
                    </div>

                    <span className="count">Rumah</span>
                  </div>
                ))}
              </div>
            </section>

            {/* PAYMENT VERIFICATION */}
            <section className="card section-card">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">PEMERIKSAAN</p>
                  <h2>Konfirmasi transfer</h2>
                </div>

                <span className="count">
                  {payments.filter(
                    (p) => p.status === "pending"
                  ).length}{" "}
                  antrean
                </span>
              </div>

              <div className="simple-list">
                {payments
                  .filter((p) => p.status === "pending")
                  .map((p) => (
                    <div className="payment-row" key={p.id}>
                      <div>
                        <b>
                          {p.bills?.period
                            ? periodLabel(p.bills.period)
                            : "Tagihan IPL"}
                        </b>

                        <span>
                          Nama penghuni:{" "}
                          {p.bills?.homes?.resident_name ||
                            "Tidak tersedia"}
                        </span>

                        <span>
                          Nomor rumah:{" "}
                          {p.bills?.homes?.house_number ||
                            "Tidak tersedia"}
                        </span>

                        <span>
                          Referensi: {p.transfer_reference}
                        </span>

                        {p.proof_url && (
                          <a
                            href={p.proof_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              display: "inline-block",
                              marginTop: "8px",
                              color: "#176B48",
                              fontWeight: 600
                            }}
                          >
                            Lihat Bukti Pembayaran ↗
                          </a>
                        )}
                      </div>

                      <div className="actions">
                        <button
                          className="approve"
                          disabled={loading}
                          onClick={() => verifyPayment(p)}
                        >
                          Verifikasi
                        </button>

                        <button
                          className="reject"
                          disabled={loading}
                          onClick={() => rejectPayment(p)}
                        >
                          Tolak
                        </button>
                      </div>
                    </div>
                  ))}

                {payments.filter(
                  (p) => p.status === "pending"
                ).length === 0 && (
                  <p className="muted empty">
                    Belum ada transfer yang menunggu verifikasi.
                  </p>
                )}
              </div>
            </section>
          </section>

          {/* BILL RECAP */}
          <section className="card section-card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">REKAP</p>
                <h2>Daftar tagihan</h2>
              </div>

              <select
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="all">Semua status</option>
                <option value="paid">Lunas</option>
                <option value="pending">Menunggu</option>
                <option value="unpaid">Belum bayar</option>
              </select>
            </div>

            <BillTable bills={visibleBills} homes={homes} />
          </section>
        </>
      ) : (
        <>
          {/* RESIDENT SUMMARY */}
          <section className="resident-summary">
            <div className="card amount-card">
              <p className="eyebrow">IURAN PER BULAN</p>
              <h2>Rp55.000</h2>
              <p>Tagihan tetap per rumah</p>

              <div className="breakdown">
                <span>Uang sampah <b>Rp18.000</b></span>
                <span>Security <b>Rp27.000</b></span>
                <span>Kas <b>Rp5.000</b></span>
                <span>Rukem <b>Rp5.000</b></span>
              </div>
            </div>

            <div className="card section-card home-card">
              <p className="eyebrow">DATA RUMAH</p>

              <h2>
                {homes.find(
                  (h) => h.id === profile.home_id
                )?.house_number || "Belum ditautkan"}
              </h2>

              <p>
                {homes.find(
                  (h) => h.id === profile.home_id
                )?.resident_name ||
                  "Hubungi admin untuk menghubungkan akun ke rumah Anda."}
              </p>

              <span className="role-pill">
                1 rumah · 1 tagihan
              </span>
            </div>
          </section>

          {/* RESIDENT BILLS */}
          <section className="card section-card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">TAGIHAN SAYA</p>
                <h2>Riwayat pembayaran</h2>
              </div>
            </div>

            <BillTable bills={myBills} homes={homes} />

            {/* PAYMENT FORM */}
            <div className="payment-submit">
              {myBills
                .filter((b) => b.status !== "paid")
                .map((b) => (
                  <div className="pay-box" key={b.id}>
                    <div>
                      <b>{periodLabel(b.period)}</b>

                      <span>
                        {money(b.amount)} ·{" "}
                        {b.status === "pending"
                          ? "Menunggu verifikasi"
                          : "Belum dibayar"}
                      </span>
                    </div>

                    {b.status !== "pending" && (
                      <div
                        className="inline-form"
                        style={{
                          flexDirection: "column",
                          alignItems: "stretch",
                          gap: "12px"
                        }}
                      >
                        <input
                          value={transferRef[b.id] || ""}
                          onChange={(e) =>
                            setTransferRef({
                              ...transferRef,
                              [b.id]: e.target.value
                            })
                          }
                          placeholder="Nomor referensi / keterangan transfer"
                        />

                        <label>
                          <b>Upload bukti pembayaran</b>

                          <input
                            type="file"
                            accept="image/jpeg,image/png,application/pdf"
                            onChange={(e) =>
                              setPaymentFiles({
                                ...paymentFiles,
                                [b.id]: e.target.files?.[0] || null
                              })
                            }
                            style={{
                              display: "block",
                              width: "100%",
                              marginTop: "8px"
                            }}
                          />

                          <small>
                            {paymentFiles[b.id]
                              ? `File dipilih: ${paymentFiles[b.id]?.name}`
                              : "JPG, PNG, atau PDF · Maksimal 5 MB"}
                          </small>
                        </label>

                        <button
                          className="primary"
                          disabled={loading}
                          onClick={() => submitTransfer(b)}
                        >
                          {loading
                            ? "Mengirim..."
                            : "Upload & Konfirmasi Pembayaran"}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
            </div>
          </section>
        </>
      )}

      <footer>
        Cluster Celesta <span>•</span> Data pembayaran tersimpan melalui Supabase
      </footer>
    </main>
  );
}

// STAT CARD
function Stat({
  title,
  value,
  note
}: {
  title: string;
  value: string;
  note: string;
}) {
  return (
    <div className="card stat">
      <span>{title}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
}

// BILL TABLE
function BillTable({
  bills,
  homes
}: {
  bills: Bill[];
  homes: Home[];
}) {
  if (!bills.length) {
    return (
      <p className="muted empty">
        Belum ada tagihan. Admin dapat membuat tagihan bulanan dari dashboard.
      </p>
    );
  }

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Rumah</th>
            <th>Periode</th>
            <th>Tagihan</th>
            <th>Status</th>
          </tr>
        </thead>

        <tbody>
          {bills.map((b) => (
            <tr key={b.id}>
              <td>
                {homes.find((h) => h.id === b.home_id)?.house_number ||
                  "Rumah"}
              </td>

              <td>{periodLabel(b.period)}</td>
              <td>{money(b.amount)}</td>

              <td>
                <span className={`status ${b.status}`}>
                  {b.status === "paid"
                    ? "Lunas"
                    : b.status === "pending"
                      ? "Menunggu"
                      : "Belum bayar"}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
