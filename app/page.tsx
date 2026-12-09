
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

type BillItem = {
  id: string;
  bill_id: string;
  component_key: "sampah" | "security" | "kas" | "rukem";
  component_name: string;
  amount: number;
  status: "unpaid" | "pending" | "paid";
  paid_at: string | null;
};

type Bill = {
  id: string;
  home_id: string;
  period: string;
  amount: number;
  status: "unpaid" | "pending" | "paid";
  paid_at: string | null;
  homes?: Home;
  bill_items?: BillItem[];
};

type PaymentItem = {
  id: string;
  payment_id: string;
  bill_item_id: string;
  amount: number;
  bill_items?: BillItem | null;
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
  payment_items?: PaymentItem[];
};

const COMPONENTS = [
  { key: "sampah", name: "Uang Sampah", amount: 18000 },
  { key: "security", name: "Security", amount: 27000 },
  { key: "kas", name: "Kas", amount: 5000 },
  { key: "rukem", name: "Rukem", amount: 5000 }
] as const;

const money = (n: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0
  }).format(Number(n || 0));

const periodLabel = (p: string) => {
  const [y, m] = p.split("-").map(Number);

  return new Date(y, m - 1, 1).toLocaleDateString("id-ID", {
    month: "long",
    year: "numeric"
  });
};

const itemTotal = (items: BillItem[]) =>
  items.reduce((sum, item) => sum + Number(item.amount || 0), 0);

const paymentTotal = (payment: Payment) =>
  (payment.payment_items || []).reduce(
    (sum, item) => sum + Number(item.amount || 0),
    0
  );

const getCurrentPeriod = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
};

export default function HomePage() {
  const [session, setSession] = useState<any>(null);
  const [profile, setProfile] = useState<Profile | null>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [isSignup, setIsSignup] = useState(false);

  const [homes, setHomes] = useState<Home[]>([]);
  const [homePage, setHomePage] = useState(1);
  const [bills, setBills] = useState<Bill[]>([]);
  const [billItems, setBillItems] = useState<BillItem[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);

  const [newHouse, setNewHouse] = useState("");
  const [newResident, setNewResident] = useState("");

  const [period, setPeriod] = useState(getCurrentPeriod);

  const [transferRef, setTransferRef] = useState<Record<string, string>>({});
  const [paymentFiles, setPaymentFiles] = useState<Record<string, File | null>>({});
  const [residentSelections, setResidentSelections] = useState<
    Record<string, string[]>
  >({});

  const [manualHomeId, setManualHomeId] = useState("");
  const [manualPeriod, setManualPeriod] = useState("");
  const [manualMethod, setManualMethod] = useState<"transfer" | "cash">("cash");
  const [manualNote, setManualNote] = useState("");
  const [manualSelectedItems, setManualSelectedItems] = useState<string[]>([]);

  const [filter, setFilter] = useState("all");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [exportingReport, setExportingReport] = useState(false);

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

  // LOAD DATA
  useEffect(() => {
    if (session?.user) {
      loadData();
    } else {
      setProfile(null);
      setHomes([]);
      setBills([]);
      setBillItems([]);
      setPayments([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  async function loadData() {
    const client = supabase;
    if (!client || !session?.user) return;

    setLoading(true);

    try {
      const [
        { data: profileData, error: profileError },
        { data: homesData, error: homesError },
        { data: billsData, error: billsError },
        { data: paymentsData, error: paymentsError }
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

      if (profileError) throw profileError;
      if (homesError) throw homesError;
      if (billsError) throw billsError;
      if (paymentsError) throw paymentsError;

      const billRows = (billsData || []) as Bill[];
      const paymentRows = (paymentsData || []) as Payment[];

      // Ambil semua rincian komponen tagihan melalui RPC.
      const itemResults = await Promise.all(
        billRows.map(async (bill) => {
          const { data, error } = await client.rpc(
            "get_ipl_bill_items",
            { p_bill_id: bill.id }
          );

          if (error) throw error;

          return (data || []).map((item: any) => ({
            ...item,
            bill_id: bill.id,
            paid_at: item.paid_at || null
          })) as BillItem[];
        })
      );

      const itemRows = itemResults.flat();

      // Peta bill_items berdasarkan ID.
      const itemMap = new Map<string, BillItem[]>();
      const itemById = new Map<string, BillItem>();

      itemRows.forEach((item) => {
        const current = itemMap.get(item.bill_id) || [];
        current.push(item);
        itemMap.set(item.bill_id, current);
        itemById.set(item.id, item);
      });

      // Hubungkan komponen ke tagihan.
      const billsWithItems = billRows.map((bill) => ({
        ...bill,
        bill_items: itemMap.get(bill.id) || []
      }));

      // Ambil payment_items secara terpisah.
      let paymentItemRows: PaymentItem[] = [];

      if (paymentRows.length > 0) {
        const paymentIds = paymentRows.map((payment) => payment.id);

        const { data, error } = await client
          .from("payment_items")
          .select("id, payment_id, bill_item_id, amount")
          .in("payment_id", paymentIds);

        if (error) throw error;

        paymentItemRows = (data || []) as PaymentItem[];
      }

      // Hubungkan payment_items dengan bill_items berdasarkan ID.
      const paymentItemMap = new Map<string, PaymentItem[]>();

      paymentItemRows.forEach((paymentItem) => {
        const matchingBillItem = itemById.get(paymentItem.bill_item_id);

        const current = paymentItemMap.get(paymentItem.payment_id) || [];

        current.push({
          ...paymentItem,
          bill_items: matchingBillItem || null
        });

        paymentItemMap.set(paymentItem.payment_id, current);
      });

      // Gabungkan payment dengan rincian komponen.
      const paymentsWithItems: Payment[] = paymentRows.map((payment) => ({
        ...payment,
        payment_items: paymentItemMap.get(payment.id) || []
      }));

      // Buat URL sementara untuk bukti pembayaran.
      const paymentsWithProof = await Promise.all(
        paymentsWithItems.map(async (payment) => {
          if (!payment.proof_path) {
            return { ...payment, proof_url: null };
          }

          const { data, error } = await client.storage
            .from("payment-proofs")
            .createSignedUrl(payment.proof_path, 600);

          if (error) {
            console.error(
              "Gagal membuat URL bukti pembayaran:",
              payment.id,
              error
            );
          }

          return {
            ...payment,
            proof_url: data?.signedUrl || null
          };
        })
      );

      setProfile(profileData as Profile);
      setHomes((homesData || []) as Home[]);
      setBillItems(itemRows);
      setBills(billsWithItems);
      setPayments(paymentsWithProof);

      // Deteksi jika payment_items tidak bisa dibaca.
      const pendingWithoutDetails = paymentsWithProof.filter(
        (payment) =>
          payment.status === "pending" &&
          (!payment.payment_items || payment.payment_items.length === 0)
      );

      if (
        profileData?.role === "admin" &&
        pendingWithoutDetails.length > 0
      ) {
        console.warn(
          "Ada pembayaran pending tanpa rincian payment_items. Periksa kebijakan SELECT RLS tabel payment_items.",
          pendingWithoutDetails.map((payment) => payment.id)
        );
      }
    } catch (error: any) {
      console.error("Gagal memuat data:", error);
      setNotice(
        "Gagal memuat data: " +
          (error?.message || "Silakan coba kembali.")
      );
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

    try {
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
            : "Pendaftaran berhasil. Cek email untuk verifikasi. Hubungi admin agar akun dihubungkan ke nomor rumah."
        );
      } else {
        const { error } = await client.auth.signInWithPassword({
          email,
          password
        });

        if (error) setNotice(error.message);
      }
    } finally {
      setLoading(false);
    }
  }

  // TAMBAH RUMAH
  async function addHome(e: FormEvent) {
    e.preventDefault();

    const client = supabase;
    if (!client) return;

    const houseNumber = newHouse.trim().toUpperCase();
    const residentName = newResident.trim();

    if (!houseNumber || !residentName) {
      setNotice("Nomor rumah dan nama warga wajib diisi.");
      return;
    }

    setLoading(true);
    setNotice("");

    try {
      const { error } = await client.from("homes").insert({
        house_number: houseNumber,
        resident_name: residentName
      });

      if (error) throw error;

      setNotice("Data rumah berhasil ditambahkan.");
      setNewHouse("");
      setNewResident("");

      await loadData();
    } catch (error: any) {
      setNotice("Gagal menambahkan rumah: " + error.message);
    } finally {
      setLoading(false);
    }
  }

  // BUAT TAGIHAN
  async function generateBills() {
    const client = supabase;
    if (!client) return;

    if (!homes.length) {
      setNotice("Belum ada data rumah.");
      return;
    }

    if (!period) {
      setNotice("Pilih periode tagihan terlebih dahulu.");
      return;
    }

    setLoading(true);
    setNotice("");

    try {
      const results = await Promise.all(
        homes.map((home) =>
          client.rpc("create_single_ipl_bill", {
            p_home_id: home.id,
            p_period: period
          })
        )
      );

      const failed = results.find((result) => result.error);
      if (failed?.error) throw failed.error;

      setNotice(
        `Tagihan ${periodLabel(period)} berhasil disiapkan untuk ${homes.length} rumah.`
      );

      await loadData();
    } catch (error: any) {
      console.error("Gagal membuat tagihan:", error);
      setNotice("Gagal membuat tagihan: " + error.message);
    } finally {
      setLoading(false);
    }
  }

  // PILIH KOMPONEN WARGA
  function toggleResidentItem(billId: string, itemId: string) {
    setResidentSelections((previous) => {
      const selected = previous[billId] || [];

      const next = selected.includes(itemId)
        ? selected.filter((id) => id !== itemId)
        : [...selected, itemId];

      return { ...previous, [billId]: next };
    });
  }

  // WARGA MENGIRIM PEMBAYARAN
  async function submitTransfer(bill: Bill) {
    const client = supabase;
    if (!client || !session?.user) return;

    const ref = (transferRef[bill.id] || "").trim();
    const file = paymentFiles[bill.id];
    const selectedIds = residentSelections[bill.id] || [];

    const currentlyUnpaidIds = (bill.bill_items || [])
      .filter((item) => item.status === "unpaid")
      .map((item) => item.id);

    const validSelectedIds = selectedIds.filter((id) =>
      currentlyUnpaidIds.includes(id)
    );

    if (!validSelectedIds.length) {
      setNotice("Pilih minimal satu komponen IPL yang belum dibayar.");
      return;
    }

    if (!ref) {
      setNotice("Isi nomor referensi atau keterangan transfer terlebih dahulu.");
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

    let uploadedPath: string | null = null;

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

      if (uploadError) throw uploadError;

      uploadedPath = path;

      const { error } = await client.rpc("submit_ipl_payment", {
        p_bill_id: bill.id,
        p_transfer_reference: ref,
        p_proof_path: path,
        p_bill_item_ids: validSelectedIds
      });

      if (error) throw error;

      setNotice(
        "Bukti pembayaran berhasil dikirim. Komponen yang dipilih menunggu verifikasi admin."
      );

      setTransferRef((previous) => ({
        ...previous,
        [bill.id]: ""
      }));

      setPaymentFiles((previous) => ({
        ...previous,
        [bill.id]: null
      }));

      setResidentSelections((previous) => ({
        ...previous,
        [bill.id]: []
      }));

      await loadData();
    } catch (error: any) {
      console.error(error);
      setNotice("Konfirmasi pembayaran gagal: " + error.message);

      if (uploadedPath) {
        console.warn("File bukti yang belum terhubung:", uploadedPath);
      }
    } finally {
      setLoading(false);
    }
  }

  // ADMIN VERIFIKASI PEMBAYARAN
  async function verifyPayment(payment: Payment) {
    const client = supabase;
    if (!client) return;

    setLoading(true);
    setNotice("");

    try {
      const { data, error } = await client
        .from("payments")
        .update({ status: "verified" })
        .eq("id", payment.id)
        .eq("status", "pending")
        .select("id");

      if (error) throw error;

      if (!data?.length) {
        throw new Error("Pembayaran sudah diproses sebelumnya.");
      }

      setNotice("Pembayaran berhasil diverifikasi.");
      await loadData();
    } catch (error: any) {
      setNotice("Gagal memverifikasi pembayaran: " + error.message);
    } finally {
      setLoading(false);
    }
  }

  // ADMIN MENOLAK PEMBAYARAN
  async function rejectPayment(payment: Payment) {
    const client = supabase;
    if (!client) return;

    setLoading(true);
    setNotice("");

    try {
      const { data, error } = await client
        .from("payments")
        .update({ status: "rejected" })
        .eq("id", payment.id)
        .eq("status", "pending")
        .select("id");

      if (error) throw error;

      if (!data?.length) {
        throw new Error("Pembayaran sudah diproses sebelumnya.");
      }

      setNotice(
        "Pembayaran ditolak. Komponen yang dipilih kembali tersedia untuk dibayar."
      );

      await loadData();
    } catch (error: any) {
      setNotice("Gagal menolak pembayaran: " + error.message);
    } finally {
      setLoading(false);
    }
  }

  // TAGIHAN MANUAL ADMIN
  const manualBill = bills.find(
    (bill) =>
      bill.home_id === manualHomeId &&
      bill.period === manualPeriod
  );

  const manualBillId = manualBill?.id || "";

  const manualAvailableItems = billItems.filter(
    (item) =>
      item.bill_id === manualBillId &&
      item.status === "unpaid"
  );

  const availablePeriods = Array.from(
    new Set(
      bills
        .filter((bill) => bill.home_id === manualHomeId)
        .map((bill) => bill.period)
    )
  ).sort((a, b) => b.localeCompare(a));

  function toggleManualItem(itemId: string) {
    setManualSelectedItems((previous) =>
      previous.includes(itemId)
        ? previous.filter((id) => id !== itemId)
        : [...previous, itemId]
    );
  }

  // ADMIN CATAT PEMBAYARAN MANUAL
  async function recordManualPayment(e: FormEvent) {
    e.preventDefault();

    const client = supabase;

    if (!client || !manualBill) {
      setNotice("Pilih rumah dan periode tagihan terlebih dahulu.");
      return;
    }

    const currentlyUnpaidIds = manualAvailableItems.map((item) => item.id);

    const validSelectedIds = manualSelectedItems.filter((id) =>
      currentlyUnpaidIds.includes(id)
    );

    if (!validSelectedIds.length) {
      setNotice("Pilih minimal satu komponen yang masih belum dibayar.");
      return;
    }

    setLoading(true);
    setNotice("");

    try {
      const { error } = await client.rpc("record_admin_ipl_payment", {
        p_bill_id: manualBill.id,
        p_payment_method: manualMethod,
        p_note: manualNote.trim() || null,
        p_bill_item_ids: validSelectedIds
      });

      if (error) throw error;

      setNotice("Pembayaran manual berhasil dicatat dan diverifikasi.");

      setManualHomeId("");
      setManualPeriod("");
      setManualMethod("cash");
      setManualNote("");
      setManualSelectedItems([]);

      await loadData();
    } catch (error: any) {
      setNotice("Gagal mencatat pembayaran: " + error.message);
    } finally {
      setLoading(false);
    }
  }

  // EXPORT LAPORAN IPL BULANAN KE EXCEL
  async function exportMonthlyReport() {
    if (profile?.role !== "admin") return;

    setExportingReport(true);
    setNotice("");

    try {
      const ExcelJS = (await import("exceljs")).default;
      const workbook = new ExcelJS.Workbook();
      workbook.creator = "Cluster Celesta";
      workbook.subject = "Laporan pembayaran IPL bulanan";
      workbook.title = `Laporan IPL ${periodLabel(period)}`;
      workbook.created = new Date();

      const periodBills = bills.filter((bill) => bill.period === period);
      const billByHome = new Map(periodBills.map((bill) => [bill.home_id, bill]));
      const itemsByBill = new Map<string, BillItem[]>();

      billItems.forEach((item) => {
        const current = itemsByBill.get(item.bill_id) || [];
        current.push(item);
        itemsByBill.set(item.bill_id, current);
      });

      const paidAmount = (bill: Bill | undefined, key: string) => {
        if (!bill) return null;
        const item = (itemsByBill.get(bill.id) || []).find(
          (row) => row.component_key === key
        );
        // Hanya pembayaran yang sudah diverifikasi admin yang ditampilkan.
        return item?.status === "paid" ? Number(item.amount || 0) : null;
      };

      const sortedHomes = [...homes].sort((a, b) =>
        a.house_number.localeCompare(b.house_number, "id", { numeric: true })
      );

      const reportRows = sortedHomes.map((home) => {
        const bill = billByHome.get(home.id);
        const sampah = paidAmount(bill, "sampah");
        const security = paidAmount(bill, "security");
        const kas = paidAmount(bill, "kas");
        const rukem = paidAmount(bill, "rukem");
        const paidValues = [sampah, security, kas, rukem].filter(
          (value): value is number => value !== null
        );
        const total = paidValues.reduce((sum, value) => sum + value, 0);
        const fullyPaid = [sampah, security, kas, rukem].every(
          (value) => value !== null
        );
        const hasPending = bill
          ? (itemsByBill.get(bill.id) || []).some((item) => item.status === "pending")
          : false;

        return {
          home,
          bill,
          sampah,
          security,
          kas,
          rukem,
          total,
          status: fullyPaid ? "LUNAS" : hasPending ? "MENUNGGU VERIFIKASI" : "BELUM LUNAS"
        };
      });

      // SHEET 1: REKAP sesuai format contoh yang diberikan.
      const recap = workbook.addWorksheet("Rekap Bulanan", {
        views: [{ state: "frozen", ySplit: 4 }],
        pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1 }
      });
      recap.mergeCells("A1:H1");
      recap.getCell("A1").value = "REKAP PEMBAYARAN IPL CLUSTER CELESTA";
      recap.getCell("A1").font = { name: "Arial", size: 16, bold: true, color: { argb: "FFFFFFFF" } };
      recap.getCell("A1").alignment = { horizontal: "center", vertical: "middle" };
      recap.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF286B58" } };
      recap.getRow(1).height = 30;
      recap.mergeCells("A2:H2");
      recap.getCell("A2").value = `PERIODE ${periodLabel(period).toLocaleUpperCase("id-ID")}`;
      recap.getCell("A2").font = { bold: true, color: { argb: "FF286B58" }, size: 12 };
      recap.getCell("A2").alignment = { horizontal: "center" };
      recap.mergeCells("A3:H3");
      recap.getCell("A3").value = "Nominal hanya ditampilkan jika komponen sudah dibayar dan diverifikasi admin.";
      recap.getCell("A3").font = { italic: true, color: { argb: "FF666666" }, size: 9 };
      recap.getCell("A3").alignment = { horizontal: "center" };

      const headers = ["NAMA", "BLOK", "SAMPAH", "SECURITY", "KAS", "RUKEM", "TOTAL", "STATUS"];
      recap.addRow(headers);
      const headerRow = recap.getRow(4);
      headerRow.height = 24;
      headerRow.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
        cell.alignment = { horizontal: "center", vertical: "middle" };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF286B58" } };
        cell.border = { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } };
      });

      reportRows.forEach((row) => {
        const excelRow = recap.addRow([
          row.home.resident_name,
          row.home.house_number,
          row.sampah,
          row.security,
          row.kas,
          row.rukem,
          row.total || null,
          row.status
        ]);
        excelRow.height = 22;
        excelRow.eachCell((cell, colNumber) => {
          cell.alignment = { horizontal: colNumber <= 2 || colNumber === 8 ? "center" : "right", vertical: "middle" };
          cell.border = { top: { style: "thin", color: { argb: "FF777777" } }, bottom: { style: "thin", color: { argb: "FF777777" } }, left: { style: "thin", color: { argb: "FF777777" } }, right: { style: "thin", color: { argb: "FF777777" } } };
          if (colNumber === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF1D0" } };
          if (colNumber === 2) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE9B8B0" } };
          if (colNumber === 3) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFE39B" } };
          if (colNumber === 4) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD8D8D8" } };
          if (colNumber === 5) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFA8C9E8" } };
          if (colNumber === 6) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFB5D6A5" } };
          if (colNumber === 7) cell.font = { bold: true };
          if (colNumber === 8) {
            cell.font = { bold: true, color: { argb: row.status === "LUNAS" ? "FF16804A" : row.status === "MENUNGGU VERIFIKASI" ? "FF9A6700" : "FFB42318" } };
          }
          if (colNumber >= 3 && colNumber <= 7) cell.numFmt = '"Rp" #,##0;[Red]("Rp" #,##0);-';
        });
      });

      const totalRow = recap.addRow([
        "TOTAL PEMASUKAN",
        "",
        reportRows.reduce((sum, row) => sum + (row.sampah || 0), 0),
        reportRows.reduce((sum, row) => sum + (row.security || 0), 0),
        reportRows.reduce((sum, row) => sum + (row.kas || 0), 0),
        reportRows.reduce((sum, row) => sum + (row.rukem || 0), 0),
        reportRows.reduce((sum, row) => sum + row.total, 0),
        ""
      ]);
      totalRow.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF286B58" } };
        cell.alignment = { horizontal: "center", vertical: "middle" };
        cell.border = { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } };
      });
      for (let col = 3; col <= 7; col++) totalRow.getCell(col).numFmt = '"Rp" #,##0;[Red]("Rp" #,##0);-';

      recap.columns = [
        { width: 28 }, { width: 18 }, { width: 16 }, { width: 16 },
        { width: 14 }, { width: 14 }, { width: 18 }, { width: 24 }
      ];
      recap.autoFilter = { from: "A4", to: `H${Math.max(4, recap.rowCount - 1)}` };

      // SHEET 2: Rincian status semua komponen, termasuk yang belum dibayar.
      const detail = workbook.addWorksheet("Detail Komponen");
      detail.addRow(["NAMA WARGA", "BLOK", "PERIODE", "KOMPONEN", "NOMINAL TAGIHAN", "STATUS", "NOMINAL DIBAYAR", "TANGGAL BAYAR"]);
      reportRows.forEach((row) => {
        const items = row.bill ? (itemsByBill.get(row.bill.id) || []) : [];
        COMPONENTS.forEach((component) => {
          const item = items.find((entry) => entry.component_key === component.key);
          detail.addRow([
            row.home.resident_name,
            row.home.house_number,
            period,
            component.name,
            item?.amount ?? component.amount,
            item?.status === "paid" ? "LUNAS" : item?.status === "pending" ? "MENUNGGU VERIFIKASI" : "BELUM DIBAYAR",
            item?.status === "paid" ? Number(item.amount || 0) : null,
            item?.status === "paid" ? item.paid_at : null
          ]);
        });
      });
      detail.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
      detail.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF286B58" } };
      detail.columns = [{ width: 26 }, { width: 18 }, { width: 14 }, { width: 22 }, { width: 20 }, { width: 24 }, { width: 20 }, { width: 22 }];
      detail.autoFilter = { from: "A1", to: `H${Math.max(1, detail.rowCount)}` };
      detail.views = [{ state: "frozen", ySplit: 1 }];
      detail.eachRow((row, rowNumber) => {
        if (rowNumber > 1) {
          row.getCell(5).numFmt = '"Rp" #,##0';
          row.getCell(7).numFmt = '"Rp" #,##0';
          row.getCell(8).numFmt = "dd mmm yyyy hh:mm";
        }
      });

      // SHEET 3: Riwayat pembayaran yang tercatat untuk periode ini.
      const history = workbook.addWorksheet("Riwayat Pembayaran");
      history.addRow(["TANGGAL", "NAMA WARGA", "BLOK", "PERIODE", "KOMPONEN", "NOMINAL", "METODE", "REFERENSI / KETERANGAN", "STATUS"]);
      payments
        .filter((payment) => payment.bills?.period === period)
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .forEach((payment) => {
          const home = payment.bills?.homes;
          const componentNames = (payment.payment_items || [])
            .map((item) => item.bill_items?.component_name || "Komponen IPL")
            .join(", ");
          const amount = paymentTotal(payment);
          history.addRow([
            payment.created_at,
            home?.resident_name || "-",
            home?.house_number || "-",
            period,
            componentNames || "-",
            amount,
            payment.payment_method === "cash" ? "Tunai" : "Transfer",
            payment.transfer_reference || "-",
            payment.status === "verified" ? "TERVERIFIKASI" : payment.status === "pending" ? "MENUNGGU" : payment.status.toUpperCase()
          ]);
        });
      history.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
      history.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF286B58" } };
      history.columns = [{ width: 22 }, { width: 26 }, { width: 18 }, { width: 14 }, { width: 34 }, { width: 18 }, { width: 14 }, { width: 36 }, { width: 20 }];
      history.views = [{ state: "frozen", ySplit: 1 }];
      history.autoFilter = { from: "A1", to: `I${Math.max(1, history.rowCount)}` };
      history.eachRow((row, rowNumber) => {
        if (rowNumber > 1) {
          row.getCell(1).numFmt = "dd mmm yyyy hh:mm";
          row.getCell(6).numFmt = '"Rp" #,##0';
        }
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer as BlobPart], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `Laporan-IPL-Cluster-Celesta-${period}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setNotice(`Laporan IPL ${periodLabel(period)} berhasil dibuat.`);
    } catch (error: any) {
      console.error("Export laporan IPL:", error);
      setNotice("Gagal membuat Excel: " + (error?.message || "Terjadi kesalahan."));
    } finally {
      setExportingReport(false);
    }
  }

  // KELUAR
  async function signOut() {
    await supabase?.auth.signOut();
  }

  // RINGKASAN DATA
  const visibleBills = useMemo(
 () =>
    bills
      .filter((bill) => filter === "all" || bill.status === filter)
      .sort((a, b) => {
        // Periode terbaru dulu
        const byPeriod = b.period.localeCompare(a.period);
        if (byPeriod !== 0) return byPeriod;

        // Dalam periode yang sama, urutkan nomor rumah (I4-11, I5-12, I6-02, J1-15, ...)
        const houseA = homes.find((h) => h.id === a.home_id)?.house_number || "";
        const houseB = homes.find((h) => h.id === b.home_id)?.house_number || "";

        return houseA.localeCompare(houseB, "id", { numeric: true });
      }),
  [bills, homes, filter]
  );

  // DATA RUMAH: tampilkan maksimal 20 rumah per halaman.
  const homesPerPage = 20;
  const totalHomePages = Math.max(1, Math.ceil(homes.length / homesPerPage));
  const currentHomePage = Math.min(homePage, totalHomePages);
  const visibleHomes = homes.slice(
    (currentHomePage - 1) * homesPerPage,
    currentHomePage * homesPerPage
  );

  useEffect(() => {
    setHomePage(1);
  }, [homes.length]);

  const paidBills = bills.filter((bill) => bill.status === "paid");
  const pendingBills = bills.filter((bill) => bill.status === "pending");
  const unpaidBills = bills.filter((bill) => bill.status === "unpaid");

  const verifiedPayments = payments.filter(
    (payment) => payment.status === "verified"
  );

  const pendingPayments = payments.filter(
    (payment) => payment.status === "pending"
  );

  const totalReceived = billItems
    .filter((item) => item.status === "paid")
    .reduce((sum, item) => sum + Number(item.amount || 0), 0);

  const totalPending = billItems
    .filter((item) => item.status === "pending")
    .reduce((sum, item) => sum + Number(item.amount || 0), 0);

  const totalUnpaid = billItems
    .filter((item) => item.status === "unpaid")
    .reduce((sum, item) => sum + Number(item.amount || 0), 0);

  const myBills = bills.filter(
    (bill) => bill.home_id === profile?.home_id
  );

  const myBillItems = billItems.filter((item) =>
    myBills.some((bill) => bill.id === item.bill_id)
  );

  const myPaidTotal = myBillItems
    .filter((item) => item.status === "paid")
    .reduce((sum, item) => sum + Number(item.amount || 0), 0);

  const myPendingTotal = myBillItems
    .filter((item) => item.status === "pending")
    .reduce((sum, item) => sum + Number(item.amount || 0), 0);

  // CEK KONFIGURASI SUPABASE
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
            <li>Jalankan SQL database.</li>
            <li>Deploy project ini ke Vercel.</li>
          </ol>
        </section>
      </main>
    );
  }

  // HALAMAN LOGIN
 // HALAMAN LOGIN
  if (!session) {
    return (
      <main className="auth-wrap">
        <section className="auth-card card">
          <img
            src="/celestalogo.png"
            alt="Logo Cluster Celesta"
            className="celesta-login-logo"
          />

          <p className="celesta-brand-name">
            CLUSTER CELESTA
          </p>

          <p className="celesta-brand-subtitle">
            RESIDENTIAL PAYMENT SYSTEM
          </p>

          <h1>
            {isSignup
              ? "Daftar Warga"
              : "Selamat Datang Warga Eropa"}
          </h1>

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

            <button
              className="primary"
              type="submit"
              disabled={loading}
            >
              {loading
                ? "Memproses..."
                : isSignup
                  ? "Daftar akun"
                  : "Masuk"}
            </button>
          </form>

          <button
            type="button"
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

  // PROFIL MASIH DIMUAT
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
    <header className="topbar">
      <div className="brand">
        <img
         src="/celestalogo.png"
  alt="Logo Cluster Celesta"
  className="brand-logo"
  style={{
    width: "48px",
    height: "48px",
    maxWidth: "48px",
    maxHeight: "48px",
    objectFit: "contain",
    flex: "0 0 48px"
  }}
        />

        <div className="brand-info">
          <strong>Cluster Celesta</strong>
          <span>Residential Payment System</span>
        </div>
      </div>

      <div className="user-area">
        <span className={`role-pill ${isAdmin ? "admin" : "resident"}`}>
          {isAdmin ? "ADMIN" : "WARGA"}
        </span>

        <button
          type="button"
          className="logout-button"
          onClick={signOut}
        >
          Keluar
        </button>
      </div>
    </header>


      <section className="welcome">
        <div>
          <p className="eyebrow">
            DASHBOARD {isAdmin ? "PENGELOLA" : "WARGA"}
          </p>

          <h1>
            Halo,{" "}
            {profile.full_name || session.user.email?.split("@")[0]} 👋
          </h1>

          <p className="muted">
            {isAdmin
              ? "Monitoring pembayaran dan kelola komponen IPL perumahan."
              : "Pilih komponen IPL yang ingin Anda bayarkan setiap bulan."}
          </p>
        </div>

        <div className="period-chip">{periodLabel(period)}</div>
      </section>

      {notice && (
        <div className="notice">
          {notice}
          <button onClick={() => setNotice("")}>×</button>
        </div>
      )}

      {isAdmin ? (
        <>
          <section className="stats-grid">
            <Stat
              title="Total rumah"
              value={String(homes.length)}
              note="Terdaftar"
            />

            <Stat
              title="Total pembayaran masuk"
              value={money(totalReceived)}
              note="Sudah diverifikasi"
            />

            <Stat
              title="Menunggu verifikasi"
              value={money(totalPending)}
              note={`${pendingPayments.length} pengajuan pembayaran`}
            />

            <Stat
              title="Komponen belum dibayar"
              value={money(totalUnpaid)}
              note="Tidak diakumulasikan sebagai tunggakan"
            />
          </section>

          <section className="stats-grid">
            <Stat
              title="Rumah lunas penuh"
              value={String(paidBills.length)}
              note="Semua komponen terbayar"
            />
            <Stat
              title="Rumah belum lunas penuh"
              value={String(bills.length - paidBills.length)}
              note="Masih ada komponen tersisa"
            />
            <Stat
              title="Tagihan menunggu"
              value={String(pendingBills.length)}
              note="Ada komponen menunggu verifikasi"
            />
            <Stat
              title="Tagihan belum dibayar"
              value={String(unpaidBills.length)}
              note="Masih ada komponen belum dibayar"
            />
          </section>

          {/* BUAT TAGIHAN */}
          <section className="card section-card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">TAGIHAN BULANAN</p>
                <h2>Periode Bulanan IPL</h2>
                <p className="muted">Pilih periode tagihan IPL.</p>
              </div>
            </div>

            <div className="inline-form">
              <label>
                Periode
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
                {loading ? "Memproses..." : "Buat tagihan semua rumah"}
              </button>
            </div>

            <div className="breakdown">
              {COMPONENTS.map((component) => (
                <span key={component.key}>
                  {component.name} <b>{money(component.amount)}</b>
                </span>
              ))}
              <strong>
                Total komponen <b>{money(55000)}</b>
              </strong>
            </div>
          </section>

          {/* LAPORAN BULANAN */}
          <section className="card section-card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">LAPORAN &amp; ARSIP</p>
                <h2>Export laporan IPL bulanan</h2>
                <p className="muted">
                  Unduh rekap per rumah, rincian status komponen, dan riwayat pembayaran dalam satu file Excel.
                </p>
              </div>
            </div>

            <div className="inline-form">
              <label>
                Periode laporan
                <input
                  type="month"
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="primary"
                onClick={exportMonthlyReport}
                disabled={exportingReport || homes.length === 0 || !period}
              >
                {exportingReport ? "Menyiapkan Excel..." : "Download Excel (.xlsx)"}
              </button>
            </div>
            <p className="muted" style={{ marginTop: "12px", fontSize: "13px" }}>
              Sel komponen yang belum lunas akan dikosongkan pada sheet rekap. Hanya pembayaran yang sudah diverifikasi admin yang dihitung sebagai pemasukan.
            </p>
          </section>

          {/* PEMBAYARAN MANUAL */}
          <section className="card section-card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">PEMBAYARAN WARGA</p>
                <h2>Catat pembayaran manual</h2>
                <p className="muted">
                  Pilih rumah, periode, dan komponen yang sudah dibayar warga.
                </p>
              </div>
            </div>

            <form className="stack compact" onSubmit={recordManualPayment}>
              <label>
                Pilih rumah
                <select
                  required
                  value={manualHomeId}
                  onChange={(e) => {
                    setManualHomeId(e.target.value);
                    setManualPeriod("");
                    setManualSelectedItems([]);
                  }}
                >
                  <option value="">-- Pilih rumah --</option>
                  {homes.map((home) => (
                    <option key={home.id} value={home.id}>
                      {home.house_number} - {home.resident_name}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Pilih periode
                <select
                  required
                  value={manualPeriod}
                  disabled={!manualHomeId}
                  onChange={(e) => {
                    setManualPeriod(e.target.value);
                    setManualSelectedItems([]);
                  }}
                >
                  <option value="">-- Pilih periode --</option>
                  {availablePeriods.map((p) => (
                    <option key={p} value={p}>
                      {periodLabel(p)}
                    </option>
                  ))}
                </select>
              </label>

              {manualHomeId && manualPeriod && (
                <>
                  {!manualBill ? (
                    <p className="muted">
                      Tagihan untuk rumah dan periode tersebut belum tersedia.
                      Silakan buat tagihan terlebih dahulu.
                    </p>
                  ) : (
                    <div className="component-picker">
                      <b>Pilih komponen yang dibayar</b>

                      {manualAvailableItems.map((item) => (
                        <label className="component-option" key={item.id}>
                          <input
                            type="checkbox"
                            checked={manualSelectedItems.includes(item.id)}
                            onChange={() => toggleManualItem(item.id)}
                          />
                          <span>{item.component_name}</span>
                          <b>{money(item.amount)}</b>
                        </label>
                      ))}

                      {manualAvailableItems.length === 0 && (
                        <p className="muted">
                          Tidak ada komponen yang tersedia. Semua komponen
                          mungkin sudah lunas atau menunggu verifikasi.
                        </p>
                      )}

                      <div className="selected-total">
                        Total dicatat:{" "}
                        <b>
                          {money(
                            manualAvailableItems
                              .filter((item) =>
                                manualSelectedItems.includes(item.id)
                              )
                              .reduce(
                                (sum, item) => sum + Number(item.amount || 0),
                                0
                              )
                          )}
                        </b>
                      </div>
                    </div>
                  )}
                </>
              )}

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
                Keterangan (opsional)
                <input
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                  placeholder="Contoh: Pembayaran langsung ke admin"
                />
              </label>

              <button
                className="primary"
                type="submit"
                disabled={
                  loading ||
                  !manualBill ||
                  manualSelectedItems.length === 0
                }
              >
                {loading ? "Menyimpan..." : "Catat pembayaran"}
              </button>
            </form>
          </section>

          {/* RIWAYAT PEMBAYARAN */}
          <section className="card section-card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">RIWAYAT</p>
                <h2>Pembayaran terverifikasi</h2>
              </div>
              <span className="count">
                {verifiedPayments.length} pembayaran
              </span>
            </div>

            <div className="simple-list">
              {verifiedPayments.slice(0, 5).map((payment) => (
                <div className="list-row" key={payment.id}>
                  <div>
                    <b>
                      {payment.bills?.homes?.house_number || "Rumah"} ·{" "}
                      {payment.bills?.homes?.resident_name || "Warga"}
                    </b>

                    <span>
                      {payment.bills?.period
                        ? periodLabel(payment.bills.period)
                        : "Tagihan IPL"}
                      {" · "}
                      {payment.payment_method === "cash"
                        ? "Tunai"
                        : "Transfer"}
                    </span>

                    <span>{payment.transfer_reference}</span>

                    <span>
                      {(payment.payment_items || [])
                        .map((item) => item.bill_items?.component_name)
                        .filter(Boolean)
                        .join(", ") || "Rincian tidak tersedia"}
                    </span>
                  </div>

                  <div style={{ textAlign: "right" }}>
                    <b>{money(paymentTotal(payment))}</b>
                    <span className="status paid">Lunas</span>
                  </div>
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
            {/* DATA RUMAH */}
            <section className="card section-card">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">PENDATAAN</p>
                  <h2>Data rumah</h2>
                </div>
                <span className="count">{homes.length} rumah</span>
              </div>

              <form className="stack compact" onSubmit={addHome}>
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

                <button className="secondary" disabled={loading}>
                  + Tambah rumah
                </button>
              </form>

              <div className="simple-list">
                {visibleHomes.map((home) => (
                  <div className="list-row" key={home.id}>
                    <div>
                      <b>{home.house_number}</b>
                      <span>{home.resident_name}</span>
                    </div>
                    <span className="count">Rumah</span>
                  </div>
                ))}
              </div>

              {homes.length > 0 && (
                <div
                  className="inline-form"
                  style={{
                    marginTop: 16,
                    justifyContent: "space-between",
                    alignItems: "center"
                  }}
                >
                  <span className="muted" style={{ fontSize: 12 }}>
                    Menampilkan {((currentHomePage - 1) * homesPerPage) + 1}–
                    {Math.min(currentHomePage * homesPerPage, homes.length)} dari {homes.length} rumah
                  </span>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <button
                      type="button"
                      className="secondary"
                      disabled={currentHomePage <= 1}
                      onClick={() => setHomePage((page) => Math.max(1, page - 1))}
                    >
                      ←
                    </button>
                    <span style={{ whiteSpace: "nowrap", fontSize: 13 }}>
                      {currentHomePage} / {totalHomePages}
                    </span>
                    <button
                      type="button"
                      className="secondary"
                      disabled={currentHomePage >= totalHomePages}
                      onClick={() => setHomePage((page) => Math.min(totalHomePages, page + 1))}
                    >
                      →
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* VERIFIKASI TRANSFER */}
            <section className="card section-card">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">PEMERIKSAAN</p>
                  <h2>Konfirmasi transfer</h2>
                </div>
                <span className="count">
                  {pendingPayments.length} antrean
                </span>
              </div>

              <div className="simple-list">
                {pendingPayments.map((payment) => {
                  const paymentItems = payment.payment_items || [];
                  const hasDetails = paymentItems.length > 0;

                  return (
                    <div className="payment-row" key={payment.id}>
                      <div>
                        <b>
                          {payment.bills?.homes?.house_number || "Rumah"} ·{" "}
                          {payment.bills?.homes?.resident_name || "Warga"}
                        </b>

                        <span>
                          Periode:{" "}
                          {payment.bills?.period
                            ? periodLabel(payment.bills.period)
                            : "Tagihan IPL"}
                        </span>

                        <div
                          style={{
                            marginTop: "10px",
                            marginBottom: "10px"
                          }}
                        >
                          <b>Rincian komponen pembayaran:</b>

                          {hasDetails ? (
                            <div style={{ marginTop: "8px" }}>
                              {paymentItems.map((item) => (
                                <div
                                  key={item.id}
                                  style={{
                                    display: "flex",
                                    justifyContent: "space-between",
                                    gap: "12px",
                                    padding: "5px 0"
                                  }}
                                >
                                  <span>
                                    {item.bill_items?.component_name ||
                                      "Komponen IPL"}
                                  </span>

                                  <b>{money(Number(item.amount || 0))}</b>
                                </div>
                              ))}

                              <div
                                style={{
                                  display: "flex",
                                  justifyContent: "space-between",
                                  gap: "12px",
                                  borderTop: "1px solid #ddd",
                                  paddingTop: "9px",
                                  marginTop: "5px"
                                }}
                              >
                                <b>Total pembayaran</b>
                                <b>{money(paymentTotal(payment))}</b>
                              </div>
                            </div>
                          ) : (
                            <div style={{ marginTop: "6px" }}>
                              <span style={{ color: "#b45309" }}>
                                Rincian payment_items tidak terbaca.
                              </span>
                              <p className="muted" style={{ fontSize: "12px" }}>
                                Periksa izin SELECT tabel payment_items untuk
                                akun admin di Supabase.
                              </p>
                            </div>
                          )}
                        </div>

                        <span>
                          Referensi: {payment.transfer_reference}
                        </span>

                        {payment.proof_url && (
                          <a
                            href={payment.proof_url}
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

                        <div className="actions">
                          <button
                            className="approve"
                            disabled={loading}
                            onClick={() => verifyPayment(payment)}
                          >
                            Verifikasi
                          </button>

                          <button
                            className="reject"
                            disabled={loading}
                            onClick={() => rejectPayment(payment)}
                          >
                            Tolak
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {pendingPayments.length === 0 && (
                  <p className="muted empty">
                    Belum ada transfer yang menunggu verifikasi.
                  </p>
                )}
              </div>
            </section>
          </section>

          {/* REKAP TAGIHAN */}
          <section className="card section-card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">REKAP</p>
                <h2>Daftar tagihan dan komponen</h2>
              </div>

              <select
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="all">Semua status</option>
                <option value="paid">Lunas penuh</option>
                <option value="pending">Menunggu</option>
                <option value="unpaid">Belum lunas penuh</option>
              </select>
            </div>

            <BillTable bills={visibleBills} homes={homes} />
          </section>
        </>
      ) : (
        <>
          {/* RINGKASAN WARGA */}
          <section className="resident-summary">
            <div className="card amount-card">
              <p className="eyebrow">KOMPONEN IPL PER BULAN</p>
              <h2>{money(55000)}</h2>
              <p>Pilih komponen sesuai pembayaran Anda.</p>

              <div className="breakdown">
                {COMPONENTS.map((component) => (
                  <span key={component.key}>
                    {component.name} <b>{money(component.amount)}</b>
                  </span>
                ))}
              </div>
            </div>

            <div className="card section-card home-card">
              <p className="eyebrow">DATA RUMAH</p>
              <h2>
                {homes.find((home) => home.id === profile.home_id)
                  ?.house_number || "Belum ditautkan"}
              </h2>
              <p>
                {homes.find((home) => home.id === profile.home_id)
                  ?.resident_name ||
                  "Hubungi admin untuk menghubungkan akun ke rumah Anda."}
              </p>
              <span className="role-pill">1 rumah</span>
            </div>
          </section>

          <section className="stats-grid">
            <Stat
              title="Komponen sudah lunas"
              value={money(myPaidTotal)}
              note="Total pembayaran terverifikasi"
            />
            <Stat
              title="Menunggu verifikasi"
              value={money(myPendingTotal)}
              note="Pengajuan pembayaran"
            />
          </section>

          {/* TAGIHAN DAN PEMBAYARAN WARGA */}
          <section className="card section-card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">TAGIHAN SAYA</p>
                <h2>Pilih komponen pembayaran</h2>
                <p className="muted">
                  Pilih komponen IPL yang ingin dibayarkan.
                </p>
              </div>
            </div>

            {!myBills.length && (
              <p className="muted empty">
                Belum ada tagihan. Silakan hubungi admin.
              </p>
            )}

            <div className="payment-submit">
              {myBills.map((bill) => {
                const items = billItems.filter(
                  (item) => item.bill_id === bill.id
                );

                const availableItems = items.filter(
                  (item) => item.status === "unpaid"
                );

                const pendingItems = items.filter(
                  (item) => item.status === "pending"
                );

                const paidItems = items.filter(
                  (item) => item.status === "paid"
                );

                const selectedIds = residentSelections[bill.id] || [];

                const selectedTotal = availableItems
                  .filter((item) => selectedIds.includes(item.id))
                  .reduce(
                    (sum, item) => sum + Number(item.amount || 0),
                    0
                  );

                return (
                  <div className="pay-box" key={bill.id}>
                    <div>
                      <b>{periodLabel(bill.period)}</b>
                      <span>
                        Sudah dibayar: {money(itemTotal(paidItems))}
                      </span>
                      <span>
                        Menunggu verifikasi: {money(itemTotal(pendingItems))}
                      </span>
                      <span>
                        Belum dibayar: {money(itemTotal(availableItems))}
                      </span>
                    </div>

                    <div className="component-picker">
                      <b>Pilih komponen yang ingin dibayar</b>

                      {availableItems.map((item) => (
                        <label className="component-option" key={item.id}>
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(item.id)}
                            onChange={() =>
                              toggleResidentItem(bill.id, item.id)
                            }
                          />
                          <span>{item.component_name}</span>
                          <b>{money(item.amount)}</b>
                        </label>
                      ))}

                      {pendingItems.map((item) => (
                        <div
                          className="component-option disabled"
                          key={item.id}
                        >
                          <span>{item.component_name}</span>
                          <span className="status pending">
                            Menunggu verifikasi
                          </span>
                          <b>{money(item.amount)}</b>
                        </div>
                      ))}

                      {paidItems.map((item) => (
                        <div
                          className="component-option disabled"
                          key={item.id}
                        >
                          <span>{item.component_name}</span>
                          <span className="status paid">Lunas</span>
                          <b>{money(item.amount)}</b>
                        </div>
                      ))}

                      {items.length === 0 && (
                        <p className="muted">
                          Rincian komponen belum tersedia. Hubungi admin.
                        </p>
                      )}

                      <div className="selected-total">
                        Total pilihan: <b>{money(selectedTotal)}</b>
                      </div>
                    </div>

                    {availableItems.length > 0 && (
                      <div
                        className="inline-form"
                        style={{
                          flexDirection: "column",
                          alignItems: "stretch",
                          gap: "12px"
                        }}
                      >
                        <input
                          value={transferRef[bill.id] || ""}
                          onChange={(e) =>
                            setTransferRef((previous) => ({
                              ...previous,
                              [bill.id]: e.target.value
                            }))
                          }
                          placeholder="Nomor referensi / keterangan transfer"
                        />

                        <label>
                          <b>Upload bukti pembayaran</b>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,application/pdf"
                            onChange={(e) =>
                              setPaymentFiles((previous) => ({
                                ...previous,
                                [bill.id]: e.target.files?.[0] || null
                              }))
                            }
                            style={{
                              display: "block",
                              width: "100%",
                              marginTop: "8px"
                            }}
                          />
                          <small>
                            {paymentFiles[bill.id]
                              ? `File dipilih: ${paymentFiles[bill.id]?.name}`
                              : "JPG, PNG, atau PDF · Maksimal 5 MB"}
                          </small>
                        </label>

                        <button
                          className="primary"
                          disabled={loading || selectedIds.length === 0}
                          onClick={() => submitTransfer(bill)}
                        >
                          {loading
                            ? "Mengirim..."
                            : `Upload & Konfirmasi ${money(selectedTotal)}`}
                        </button>
                      </div>
                    )}

                    {availableItems.length === 0 &&
                      pendingItems.length === 0 &&
                      paidItems.length > 0 && (
                        <span className="status paid">
                          Semua komponen bulan ini sudah lunas
                        </span>
                      )}
                  </div>
                );
              })}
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

// KARTU STATISTIK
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

// TABEL TAGIHAN
function BillTable({
  bills,
  homes
}: {
  bills: Bill[];
  homes: Home[];
}) {
  const [billPage, setBillPage] = useState(1);
  const billsPerPage = 20;
  const totalBillPages = Math.max(1, Math.ceil(bills.length / billsPerPage));
  const currentBillPage = Math.min(billPage, totalBillPages);
  const paginatedBills = bills.slice(
    (currentBillPage - 1) * billsPerPage,
    currentBillPage * billsPerPage
  );

  useEffect(() => {
    setBillPage(1);
  }, [bills]);

  if (!bills.length) {
    return (
      <p className="muted empty">
        Belum ada tagihan. Admin dapat menyiapkan tagihan bulanan dari dashboard.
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
            <th>Komponen dibayar</th>
            <th>Menunggu</th>
            <th>Belum dibayar</th>
            <th>Status</th>
          </tr>
        </thead>

        <tbody>
          {paginatedBills.map((bill) => {
            const items = bill.bill_items || [];
            const paidItems = items.filter((item) => item.status === "paid");
            const pendingItems = items.filter((item) => item.status === "pending");
            const unpaidItems = items.filter((item) => item.status === "unpaid");

            return (
              <tr key={bill.id}>
                <td>
                  {homes.find((home) => home.id === bill.home_id)
                    ?.house_number || "Rumah"}
                </td>
                <td>{periodLabel(bill.period)}</td>
                <td>{money(itemTotal(paidItems))}</td>
                <td>{money(itemTotal(pendingItems))}</td>
                <td>{money(itemTotal(unpaidItems))}</td>
                <td>
                  <span className={`status ${bill.status}`}>
                    {bill.status === "paid"
                      ? "Lunas penuh"
                      : bill.status === "pending"
                        ? "Menunggu"
                        : "Belum lunas penuh"}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {bills.length > 0 && (
        <div
          className="inline-form"
          style={{
            marginTop: 16,
            justifyContent: "space-between",
            alignItems: "center"
          }}
        >
          <span className="muted" style={{ fontSize: 12 }}>
            Menampilkan {((currentBillPage - 1) * billsPerPage) + 1}–
            {Math.min(currentBillPage * billsPerPage, bills.length)} dari {bills.length} tagihan
          </span>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button
              type="button"
              className="secondary"
              disabled={currentBillPage <= 1}
              onClick={() => setBillPage((page) => Math.max(1, page - 1))}
            >
              ←
            </button>
            <span style={{ whiteSpace: "nowrap", fontSize: 13 }}>
              {currentBillPage} / {totalBillPages}
            </span>
            <button
              type="button"
              className="secondary"
              disabled={currentBillPage >= totalBillPages}
              onClick={() => setBillPage((page) => Math.min(totalBillPages, page + 1))}
            >
              →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
