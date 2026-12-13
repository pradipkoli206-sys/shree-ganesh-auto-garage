export type LanguageMode = 'en' | 'mr' | 'mixed';
export type UserRole = 'owner' | 'staff' | 'mechanic';

export type NavSection =
  | 'dashboard'
  | 'pos'
  | 'job_cards'
  | 'customers'
  | 'products'
  | 'purchases'
  | 'khata'
  | 'accounts'
  | 'reports'
  | 'settings';

export type PaymentMode = 'cash' | 'upi' | 'card' | 'credit';
export type PaymentStatus = 'Paid' | 'Partial' | 'Unpaid';
export type BillMode = 'parts' | 'repair';
export type BillStatus = 'active' | 'cancelled' | 'returned';

export type JobWorkStatus = 'Pending' | 'In Progress' | 'Completed' | 'Delivered';
export type JobApprovalStatus = 'Waiting' | 'Approved' | 'Rejected';

export type StockMovementType =
  | 'purchase'
  | 'sale'
  | 'repair_use'
  | 'return_saleable'
  | 'damage'
  | 'missing'
  | 'opening'
  | 'manual_adjustment'
  | 'bill_reversal'
  | 'purchase_return';

export type ExpenseCategory =
  | 'outside_work_paid'
  | 'garage_daily'
  | 'transport'
  | 'miscellaneous';

export interface Customer {
  id: string;
  name: string;
  mobile: string;
  address?: string;
  notes?: string;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Vehicle {
  id: string;
  customerId: string;
  vehicleNumber: string;
  model: string;
  registrationDetails?: string;
  notes?: string;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  name: string;
  internalCode: string;
  barcode: string;
  purchasePrice: number;
  sellingPrice: number;
  stock: number;
  compatibleModel: string;
  unit: string;
  minStock: number;
  description?: string;
  photoDataUrl?: string;
  gstSlab: number; // 0, 5, 18, 28
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BillItem {
  id: string;
  billId: string;
  type: 'part' | 'labour' | 'outside_work';
  productId?: string;
  name: string;
  barcode?: string;
  unit: string;
  qty: number;
  rate: number;
  purchaseRate: number; // Used for COGS profit calculation on parts
  discount: number;
  gstRate: number; // Total GST slab (e.g. 18 => 9% CGST + 9% SGST)
  cgst: number;
  sgst: number;
  lineTotal: number;
  outsideCostPaid?: number; // Cost paid to outside lathe/welding/electrician shop
}

export interface PaymentBreakup {
  cash: number;
  upi: number;
  upiVerified: boolean; // Critical UPI rule: QR display does NOT mark Paid unless verified
  card: number;
  credit: number;
}

export interface Bill {
  id: string;
  transactionId: string; // Duplicate bill protection
  billNumber: string;
  date: string; // IST YYYY-MM-DD
  dateTime: string; // ISO string
  mode: BillMode;
  isEstimate: boolean;
  isGst: boolean;
  customerId?: string;
  customerName: string;
  customerMobile: string;
  vehicleId?: string;
  vehicleNumber?: string;
  vehicleModel?: string;
  jobCardId?: string;
  subtotal: number;
  itemDiscountTotal: number;
  billDiscount: number;
  taxableAmount: number;
  cgstTotal: number;
  sgstTotal: number;
  gstTotal: number;
  grandTotal: number;
  partsIncome: number;
  labourIncome: number;
  outsideWorkIncome: number;
  partsCostTotal: number; // COGS of sold/used parts ONLY
  outsideWorkCostPaid: number;
  paidAmount: number;
  pendingAmount: number;
  paymentStatus: PaymentStatus;
  paymentBreakup: PaymentBreakup;
  status: BillStatus;
  notes?: string;
  createdBy: string;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentRecord {
  id: string;
  date: string; // IST YYYY-MM-DD
  dateTime: string;
  direction: 'in' | 'out';
  category: 'bill_payment' | 'old_credit_collection' | 'supplier_payment' | 'refund';
  billId?: string;
  billNumber?: string;
  customerId?: string;
  customerName?: string;
  supplierId?: string;
  supplierName?: string;
  mode: 'cash' | 'upi' | 'card';
  amount: number;
  upiVerified?: boolean;
  reference?: string;
  notes?: string;
  createdBy: string;
  createdAt: string;
}

export interface JobCardExtraWork {
  id: string;
  description: string;
  estimatedCost: number;
  approved: boolean;
  approvedAt?: string;
}

export interface JobCard {
  id: string;
  jobCardNumber: string;
  date: string; // IST YYYY-MM-DD
  receivedDateTime: string;
  customerId: string;
  customerName: string;
  customerMobile: string;
  vehicleId?: string;
  vehicleNumber: string;
  vehicleModel: string;
  odometer?: string;
  complaint: string;
  vehicleCondition?: string;
  estParts: number;
  estLabour: number;
  estOutsideWork: number;
  extraWorkItems: JobCardExtraWork[];
  approvalStatus: JobApprovalStatus;
  approvalNotes?: string;
  assignedMechanic: string;
  workStatus: JobWorkStatus;
  finalBillId?: string;
  finalBillNumber?: string;
  deliveryDateTime?: string;
  paymentStatus: PaymentStatus;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Supplier {
  id: string;
  name: string;
  mobile: string;
  address?: string;
  notes?: string;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseItem {
  id: string;
  purchaseId: string;
  productId: string;
  productName: string;
  qty: number;
  purchaseRate: number;
  lineTotal: number;
}

export interface Purchase {
  id: string;
  invoiceNumber: string;
  date: string; // IST YYYY-MM-DD
  dateTime: string;
  supplierId: string;
  supplierName: string;
  subtotal: number;
  discount: number;
  otherCharges: number;
  totalAmount: number;
  paidAmount: number;
  pendingAmount: number;
  paymentStatus: PaymentStatus;
  paymentMode: PaymentMode;
  notes?: string;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StockMovement {
  id: string;
  date: string; // IST YYYY-MM-DD
  dateTime: string;
  productId: string;
  productName: string;
  type: StockMovementType;
  qtyChange: number; // + for increase, - for decrease
  stockAfter: number;
  reason: string;
  referenceType?: 'bill' | 'purchase' | 'return' | 'manual' | 'opening';
  referenceId?: string;
  createdBy: string;
}

export interface SupplierLedgerEntry {
  id: string;
  supplierId: string;
  date: string;
  dateTime: string;
  type: 'purchase' | 'payment' | 'return' | 'adjustment';
  debit: number; // Purchase payable
  credit: number; // Payment made / return
  mode?: string;
  reference?: string;
  notes?: string;
  purchaseId?: string;
  createdBy: string;
}

export interface CustomerLedgerEntry {
  id: string;
  customerId: string;
  date: string;
  dateTime: string;
  type: 'bill_credit' | 'payment' | 'return_credit' | 'adjustment' | 'bill_reversal';
  debit: number; // New udhari / due added
  credit: number; // Payment received / credit reversal
  mode?: string;
  billId?: string;
  billNumber?: string;
  reason?: string;
  notes?: string;
  createdBy: string;
}

export interface Expense {
  id: string;
  date: string; // IST YYYY-MM-DD
  dateTime: string;
  category: ExpenseCategory;
  title: string;
  amount: number;
  paymentMode: 'cash' | 'upi' | 'card';
  billId?: string;
  notes?: string;
  createdBy: string;
  deletedAt: string | null;
  createdAt: string;
}

export interface DailyMetrics {
  date: string;
  totalBills: number;
  grossSales: number;
  totalDiscounts: number;
  partsIncome: number;
  labourIncome: number;
  outsideWorkIncome: number;
  partsCostUsed: number; // ONLY sold/used parts COGS
  outsideWorkCostPaid: number;
  otherExpenses: number;
  totalExpenses: number;
  netProfit: number;
  cashReceived: number; // Today's bill cash + today's old credit cash
  upiReceived: number;
  cardReceived: number;
  newCredit: number; // Unpaid credit created today
  oldCreditCollected: number; // Separate collection metric
  cashExpenses: number;
  pendingJobCardsCount: number;
  lowStockCount: number;
  totalPendingCustomerPayments: number;
}

export interface DailySummaryRecord {
  date: string; // Primary key YYYY-MM-DD
  openingCash: number;
  cashPaidOut: number;
  expectedClosingCash: number;
  notes?: string;
  metrics: DailyMetrics;
  savedBy: string;
  savedAt: string;
}

export interface UserAccount {
  id: string;
  name: string;
  role: UserRole;
  pin: string;
  active: boolean;
  createdAt: string;
}

export interface SyncQueueItem {
  id: string;
  entity: string;
  entityId: string;
  action: 'create' | 'update' | 'delete' | 'restore';
  payload: unknown;
  status: 'pending' | 'synced' | 'failed';
  retries: number;
  lastError?: string;
  createdAt: string;
  syncedAt?: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  date: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  action: string;
  entity: string;
  entityId: string;
  summary: string;
}

export interface RepairQuickButton {
  id: string;
  label: string;
  rate: number;
  type: 'labour' | 'outside_work';
}

export interface GarageSettings {
  id: 'default';
  garageName: string;
  ownerName?: string;
  address: string;
  mobile: string;
  logoDataUrl?: string;
  invoiceFooter: string;
  upiId: string;
  gstEnabled: boolean;
  gstin: string;
  defaultGstSlab: number;
  taxSlabs: number[];
  defaultBillType: 'non_gst' | 'gst';
  currency: string;
  dateFormat: string;
  timezone: 'Asia/Kolkata';
  billPrefix: string;
  jobCardPrefix: string;
  printLayout: 'thermal_80' | 'thermal_58' | 'a4';
  barcodePrefix: string;
  allowNegativeStockOverride: boolean;
  language: LanguageMode;
  vehicleModels: string[];
  productUnits: string[];
  repairQuickButtons: RepairQuickButton[];
  cloudSyncWebhookUrl: string;
  cloudSyncApiKey: string;
  autoSyncEnabled: boolean;
  lastBackupAt?: string;
  lastPdfBackupAt?: string;
  lastSyncedAt?: string;
}

export interface HeldBill {
  id: string;
  label: string;
  savedAt: string;
  mode: BillMode;
  isEstimate: boolean;
  isGst: boolean;
  customerId?: string;
  customerName: string;
  customerMobile: string;
  vehicleId?: string;
  vehicleNumber?: string;
  vehicleModel?: string;
  jobCardId?: string;
  billDiscount: number;
  notes?: string;
  items: Omit<BillItem, 'billId'>[];
}

export interface FullBackupPayload {
  schemaVersion: number;
  exportedAt: string;
  appName: string;
  timezone: 'Asia/Kolkata';
  data: {
    customers: Customer[];
    vehicles: Vehicle[];
    products: Product[];
    bills: Bill[];
    bill_items: BillItem[];
    payments: PaymentRecord[];
    job_cards: JobCard[];
    purchases: Purchase[];
    purchase_items: PurchaseItem[];
    stock_movements: StockMovement[];
    suppliers: Supplier[];
    supplier_ledger: SupplierLedgerEntry[];
    customer_ledger: CustomerLedgerEntry[];
    expenses: Expense[];
    daily_summary: DailySummaryRecord[];
    users_roles: UserAccount[];
    sync_queue: SyncQueueItem[];
    audit_log: AuditLogEntry[];
    settings: GarageSettings[];
    held_bills: HeldBill[];
  };
}
