import type { HarArchive } from '@har2flow/har-core';
import erpInvoices from './erp-invoices.json';
import saasAdmin from './saas-admin.json';
import ecommerceFulfillment from './ecommerce-fulfillment.json';

export interface SampleCapture {
  id: 'erp-invoices' | 'saas-admin' | 'ecommerce-fulfillment';
  label: string;
  portalType: string;
  summary: string;
  archive: HarArchive;
}

export const SAMPLE_CAPTURES: SampleCapture[] = [
  {
    id: 'erp-invoices',
    label: 'ERP Invoices',
    portalType: 'Session Cookie + HTML Meta CSRF',
    summary: 'Login -> Dashboard HTML CSRF -> Org Invoices -> Detail x2 -> Export PDF',
    archive: erpInvoices as HarArchive,
  },
  {
    id: 'saas-admin',
    label: 'SaaS Admin',
    portalType: 'OAuth Refresh + Bearer JWT',
    summary: 'OAuth Token -> Workspaces -> Members -> Invite -> Seat Patch -> Revoke',
    archive: saasAdmin as HarArchive,
  },
  {
    id: 'ecommerce-fulfillment',
    label: 'E-Commerce Ops',
    portalType: 'Bearer JWT + Cursor Pagination',
    summary: 'Auth Session -> Paginated Orders -> Order Detail x2 -> Labels -> Tracking',
    archive: ecommerceFulfillment as HarArchive,
  },
];
