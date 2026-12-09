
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
