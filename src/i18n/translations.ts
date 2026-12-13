import type { LanguageMode } from '../types';

type DictEntry = { en: string; mr: string };

const DICT: Record<string, DictEntry> = {
  app_title: { en: 'Auto Garage Manager', mr: 'ऑटो गॅरेज मॅनेजर' },
  dashboard: { en: 'Dashboard', mr: 'डॅशबोर्ड' },
  pos_billing: { en: 'POS Billing', mr: 'पीओएस बिलिंग' },
  job_cards: { en: 'Garage Job Card', mr: 'गॅरेज जॉब कार्ड' },
  customers: { en: 'Customers', mr: 'ग्राहक' },
  products_stock: { en: 'Products & Stock', mr: 'पार्ट्स व स्टॉक' },
  purchases_suppliers: { en: 'Purchase & Suppliers', mr: 'खरेदी व पुरवठादार' },
  khata: { en: 'Khata / Udhari', mr: 'खाते / उधारी' },
  accounts: { en: 'Accounts', mr: 'हिशोब व क्लोजिंग' },
  reports: { en: 'Reports', mr: 'अहवाल' },
  settings_backup: { en: 'Settings & Backup', mr: 'सेटिंग्ज व बॅकअप' },

  // Mobile short nav labels
  nav_home: { en: 'Home', mr: 'मुख्य' },
  nav_billing: { en: 'Billing', mr: 'बिलिंग' },
  nav_job_card: { en: 'Job Card', mr: 'जॉब कार्ड' },
  nav_stock: { en: 'Stock', mr: 'स्टॉक' },
  nav_more: { en: 'More', mr: 'अधिक' },

  // Dashboard cards
  todays_sales: { en: "Today's Total Sales", mr: 'आजची एकूण विक्री' },
  todays_parts_cost: { en: "Today's Parts Cost", mr: 'आजचा पार्ट्स खर्च' },
  todays_labour: { en: "Today's Labour Income", mr: 'आजची मजुरी आवक' },
  outside_work: { en: 'Outside Work Amount', mr: 'बाहेरील कामाची रक्कम' },
  todays_expenses: { en: "Today's Expenses", mr: 'आजचा खर्च' },
  todays_net_profit: { en: "Today's Net Profit", mr: 'आजचा निव्वळ नफा' },
  cash_received: { en: 'Cash Received', mr: 'रोख जमा' },
  upi_received: { en: 'UPI Received', mr: 'UPI जमा' },
  card_received: { en: 'Card Received', mr: 'कार्ड जमा' },
  new_credit: { en: 'New Credit (Udhari)', mr: 'आजची नवीन उधारी' },
  old_credit_collection: { en: 'Old Credit Collection', mr: 'जुनी उधारी वसुली' },
  pending_job_cards: { en: 'Pending Job Cards', mr: 'प्रलंबित जॉब कार्ड' },
  low_stock_products: { en: 'Low Stock Products', mr: 'कमी स्टॉक पार्ट्स' },
  pending_customer_payments: { en: 'Pending Customer Dues', mr: 'ग्राहक बाकी उधारी' },

  // Quick actions
  new_bill: { en: 'New Bill', mr: 'नवीन बिल' },
  new_job_card: { en: 'New Job Card', mr: 'नवीन जॉब कार्ड' },
  add_product: { en: 'Add Product', mr: 'पार्ट जोडा' },
  purchase_entry: { en: 'Purchase Entry', mr: 'खरेदी नोंद' },
  add_expense: { en: 'Add Expense', mr: 'खर्च नोंद' },
  receive_payment: { en: 'Receive Payment', mr: 'उधारी जमा' },

  // Common actions
  save: { en: 'Save', mr: 'जतन करा' },
  cancel: { en: 'Cancel', mr: 'रद्द करा' },
  edit: { en: 'Edit', mr: 'बदल करा' },
  delete: { en: 'Delete', mr: 'काढून टाका' },
  restore: { en: 'Restore', mr: 'पुन्हा आणा' },
  search: { en: 'Search', mr: 'शोधा' },
  print: { en: 'Print', mr: 'प्रिंट' },
  export_pdf: { en: 'Export PDF', mr: 'PDF डाउनलोड' },
  whatsapp_share: { en: 'WhatsApp Share', mr: 'व्हॉट्सअॅप शेअर' },
  smart_search: { en: 'Smart Search', mr: 'स्मार्ट शोध' },
  voice_search: { en: 'Voice Search', mr: 'व्हॉइस शोध' },
  today: { en: 'Today', mr: 'आज' },
  logout: { en: 'Switch User', mr: 'युजर बदला' },
  offline_mode: { en: 'Offline Mode — Saved locally on device', mr: 'ऑफलाइन मोड — डेटा मोबाईलवर सुरक्षित आहे' },

  // Billing
  parts_only_sale: { en: 'Parts-Only Sale', mr: 'फक्त पार्ट्स विक्री' },
  repair_bill: { en: 'Repair Bill', mr: 'रिपेअर बिल' },
  non_gst_memo: { en: 'Non-GST / Cash Memo', mr: 'नॉन-GST / कॅश मेमो' },
  gst_invoice: { en: 'GST Invoice', mr: 'GST इनव्हॉइस' },
  hold_bill: { en: 'Hold Bill', mr: 'बिल होल्ड करा' },
  resume_bill: { en: 'Resume Held Bill', mr: 'होल्ड बिल उघडा' },
  save_estimate: { en: 'Save Estimate', mr: 'अंदाजपत्रक जतन करा' },
  save_final_bill: { en: 'Save Final Bill', mr: 'अंतिम बिल जतन करा' },
  upi_rule_warning: {
    en: 'Showing UPI QR does NOT mark payment as Paid. Tick verification only after confirming actual receipt.',
    mr: 'UPI QR दाखवला म्हणजे पेमेंट झाले असे नाही. पैसे खरोखर जमा झाल्यावरच Verify टिक करा.',
  },
};

export function t(key: string, lang: LanguageMode): string {
  const entry = DICT[key];
  if (!entry) return key;
  if (lang === 'en') return entry.en;
  if (lang === 'mr') return entry.mr;
  return `${entry.en} (${entry.mr})`;
}
