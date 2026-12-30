"use server";

import { headers } from "next/headers";
import { lookupInvoiceCompany, type GusLookupState } from "@/lib/invoice-gus-lookup";

/**
 * „Pobierz dane z GUS” w formularzu „Chcę fakturę”. Przyjmuje tylko slug wydarzenia (kasa,
 * z której pochodzi żądanie) i NIP; reszta — walidacja, limity, pamięć — w lookupInvoiceCompany.
 */
export async function fetchInvoiceCompanyFromGus(slug: string, nip: string): Promise<GusLookupState> {
  return lookupInvoiceCompany({ slug, nip, headers: await headers() });
}
