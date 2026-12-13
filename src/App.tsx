import React from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Layout } from './components/Layout';
import { DashboardView } from './components/DashboardView';
import { POSBillingView } from './components/POSBillingView';
import { JobCardsView } from './components/JobCardsView';
import { CustomersView } from './components/CustomersView';
import { ProductsStockView } from './components/ProductsStockView';
import { PurchaseSuppliersView } from './components/PurchaseSuppliersView';
import { KhataView } from './components/KhataView';
import { AccountsView } from './components/AccountsView';
import { ReportsView } from './components/ReportsView';
import { SettingsBackupView } from './components/SettingsBackupView';
import { BillPreviewModal } from './components/BillPreviewModal';

const AppShell: React.FC = () => {
  const {
    loading,
    activeSection,
    billToPreview,
    setBillToPreview,
  } = useApp();

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-2 border-slate-900 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-medium text-slate-600">Opening garage database...</p>
        </div>
      </div>
    );
  }

  const renderSection = () => {
    switch (activeSection) {
      case 'dashboard':
        return <DashboardView />;
      case 'pos':
        return <POSBillingView />;
      case 'job_cards':
        return <JobCardsView />;
      case 'customers':
        return <CustomersView />;
      case 'products':
        return <ProductsStockView />;
      case 'purchases':
        return <PurchaseSuppliersView />;
      case 'khata':
        return <KhataView />;
      case 'accounts':
        return <AccountsView />;
      case 'reports':
        return <ReportsView />;
      case 'settings':
        return <SettingsBackupView />;
      default:
        return <DashboardView />;
    }
  };

  return (
    <Layout>
      {renderSection()}
      {billToPreview && (
        <BillPreviewModal
          bill={billToPreview.bill}
          items={billToPreview.items}
          onClose={() => setBillToPreview(null)}
        />
      )}
    </Layout>
  );
};

export default function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}
