import React, { useMemo, useState } from 'react';
import {
  Plus,
  Wrench,
  CheckCircle2,
  Clock,
  Receipt,
  History,
  Trash2,
  X,
  Edit3,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { generateId } from '../db/database';
import type { JobApprovalStatus, JobCard, JobCardExtraWork, JobWorkStatus } from '../types';
import { formatINR, formatISTDateTime, getISTDateString } from '../utils/timezone';

const WORK_STATUSES: JobWorkStatus[] = ['Pending', 'In Progress', 'Completed', 'Delivered'];
const APPROVAL_STATUSES: JobApprovalStatus[] = ['Waiting', 'Approved', 'Rejected'];

export const JobCardsView: React.FC = () => {
  const {
    data,
    currentUser,
    isOwner,
    isMechanic,
    notify,
    saveJobCard,
    saveCustomer,
    saveVehicle,
    softDeleteRecord,
    setJobCardToBill,
    setActiveSection,
    setBillToPreview,
  } = useApp();

  const [statusFilter, setStatusFilter] = useState<'All' | JobWorkStatus>('All');
  const [formOpen, setFormOpen] = useState(false);
  const [editingJc, setEditingJc] = useState<JobCard | null>(null);
  const [historyVehicle, setHistoryVehicle] = useState<string | null>(null);

  // Form fields
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [vehicleModel, setVehicleModel] = useState(data.settings.vehicleModels[0] ?? 'Bajaj RE');
  const [customModel, setCustomModel] = useState('');
  const [odometer, setOdometer] = useState('');
  const [complaint, setComplaint] = useState('');
  const [vehicleCondition, setVehicleCondition] = useState('');
  const [estParts, setEstParts] = useState('0');
  const [estLabour, setEstLabour] = useState('0');
  const [estOutsideWork, setEstOutsideWork] = useState('0');
  const [approvalStatus, setApprovalStatus] = useState<JobApprovalStatus>('Waiting');
  const [assignedMechanic, setAssignedMechanic] = useState('');
  const [workStatus, setWorkStatus] = useState<JobWorkStatus>('Pending');
  const [extraWorkItems, setExtraWorkItems] = useState<JobCardExtraWork[]>([]);
  const [newExtraDesc, setNewExtraDesc] = useState('');
  const [newExtraCost, setNewExtraCost] = useState('');

  const activeCustomers = useMemo(() => data.customers.filter((c) => !c.deletedAt), [data.customers]);
  const mechanics = useMemo(
    () => data.users.filter((u) => u.active && (u.role === 'mechanic' || u.role === 'owner' || u.role === 'staff')),
    [data.users]
  );

  const visibleJobCards = useMemo(() => {
    return data.jobCards.filter((jc) => {
      if (jc.deletedAt) return false;
      if (isMechanic && currentUser) {
        if (jc.assignedMechanic && jc.assignedMechanic !== currentUser.name) return false;
      }
      if (statusFilter !== 'All' && jc.workStatus !== statusFilter) return false;
      return true;
    });
  }, [currentUser, data.jobCards, isMechanic, statusFilter]);

  const openNewJobCard = () => {
    setEditingJc(null);
    setCustomerId('');
    setCustomerName('');
    setCustomerMobile('');
    setVehicleNumber('');
    setVehicleModel(data.settings.vehicleModels[0] ?? 'Bajaj RE');
    setCustomModel('');
    setOdometer('');
    setComplaint('');
    setVehicleCondition('');
    setEstParts('0');
    setEstLabour('0');
    setEstOutsideWork('0');
    setApprovalStatus('Waiting');
    setAssignedMechanic(mechanics.find((m) => m.role === 'mechanic')?.name ?? mechanics[0]?.name ?? '');
    setWorkStatus('Pending');
    setExtraWorkItems([]);
    setFormOpen(true);
  };

  const openEditJobCard = (jc: JobCard) => {
    setEditingJc(jc);
    setCustomerId(jc.customerId);
    setCustomerName(jc.customerName);
    setCustomerMobile(jc.customerMobile);
    setVehicleNumber(jc.vehicleNumber);
    const known = data.settings.vehicleModels.includes(jc.vehicleModel);
    setVehicleModel(known ? jc.vehicleModel : '__custom__');
    setCustomModel(known ? '' : jc.vehicleModel);
    setOdometer(jc.odometer ?? '');
    setComplaint(jc.complaint);
    setVehicleCondition(jc.vehicleCondition ?? '');
    setEstParts(String(jc.estParts));
    setEstLabour(String(jc.estLabour));
    setEstOutsideWork(String(jc.estOutsideWork));
    setApprovalStatus(jc.approvalStatus);
    setAssignedMechanic(jc.assignedMechanic);
    setWorkStatus(jc.workStatus);
    setExtraWorkItems(jc.extraWorkItems ?? []);
    setFormOpen(true);
  };

  const handleSaveJobCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim() || !customerMobile.trim() || !vehicleNumber.trim() || !complaint.trim()) {
      notify('error', 'Customer Name, Mobile, Vehicle Number, and Complaint are required.');
      return;
    }

    const effectiveModel = vehicleModel === '__custom__' ? customModel.trim() || 'Custom Auto' : vehicleModel;
    let resolvedCustomerId = customerId;
    if (!resolvedCustomerId) {
      const existing = activeCustomers.find((c) => c.mobile === customerMobile.trim());
      if (existing) {
        resolvedCustomerId = existing.id;
      } else {
        const created = await saveCustomer({ name: customerName.trim(), mobile: customerMobile.trim() });
        resolvedCustomerId = created.id;
      }
    }

    let resolvedVehicleId = editingJc?.vehicleId;
    if (!resolvedVehicleId) {
      const existingVeh = data.vehicles.find(
        (v) => !v.deletedAt && v.vehicleNumber.toUpperCase() === vehicleNumber.trim().toUpperCase()
      );
      if (existingVeh) {
        resolvedVehicleId = existingVeh.id;
      } else {
        const createdVeh = await saveVehicle({
          customerId: resolvedCustomerId,
          vehicleNumber: vehicleNumber.trim().toUpperCase(),
          model: effectiveModel,
        });
        resolvedVehicleId = createdVeh.id;
      }
    }

    const now = new Date().toISOString();
    const today = getISTDateString();
    const jcNum =
      editingJc?.jobCardNumber ??
      `${data.settings.jobCardPrefix || 'JC'}-${today.replace(/-/g, '').slice(2)}-${String(data.jobCards.length + 1).padStart(3, '0')}`;

    await saveJobCard(
      {
        jobCardNumber: jcNum,
        date: editingJc?.date ?? today,
        receivedDateTime: editingJc?.receivedDateTime ?? now,
        customerId: resolvedCustomerId,
        customerName: customerName.trim(),
        customerMobile: customerMobile.trim(),
        vehicleId: resolvedVehicleId,
        vehicleNumber: vehicleNumber.trim().toUpperCase(),
        vehicleModel: effectiveModel,
        odometer: odometer.trim(),
        complaint: complaint.trim(),
        vehicleCondition: vehicleCondition.trim(),
        estParts: Number(estParts) || 0,
        estLabour: Number(estLabour) || 0,
        estOutsideWork: Number(estOutsideWork) || 0,
        extraWorkItems,
        approvalStatus,
        assignedMechanic,
        workStatus,
        finalBillId: editingJc?.finalBillId,
        finalBillNumber: editingJc?.finalBillNumber,
        deliveryDateTime:
          workStatus === 'Delivered' ? editingJc?.deliveryDateTime ?? now : editingJc?.deliveryDateTime,
        paymentStatus: editingJc?.paymentStatus ?? 'Unpaid',
      },
      editingJc?.id
    );
    setFormOpen(false);
  };

  const quickUpdateWorkStatus = async (jc: JobCard, nextStatus: JobWorkStatus) => {
    await saveJobCard(
      {
        ...jc,
        workStatus: nextStatus,
        deliveryDateTime: nextStatus === 'Delivered' ? jc.deliveryDateTime ?? new Date().toISOString() : jc.deliveryDateTime,
      },
      jc.id
    );
  };

  const quickUpdateApproval = async (jc: JobCard, nextApp: JobApprovalStatus) => {
    await saveJobCard({ ...jc, approvalStatus: nextApp }, jc.id);
  };

  // Previous Vehicle Repair History lookup
  const vehicleHistoryData = useMemo(() => {
    if (!historyVehicle) return null;
    const norm = historyVehicle.toUpperCase();
    const prevJobs = data.jobCards.filter((j) => !j.deletedAt && j.vehicleNumber.toUpperCase() === norm);
    const prevBills = data.bills.filter(
      (b) => !b.deletedAt && !b.isEstimate && (b.vehicleNumber ?? '').toUpperCase() === norm
    );
    return { prevJobs, prevBills };
  }, [data.bills, data.jobCards, historyVehicle]);

  return (
    <div className="space-y-4">
      {/* Top Filter & Create Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-lg">
          {(['All', ...WORK_STATUSES] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`h-9 px-3 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer ${
                statusFilter === st ? 'bg-slate-900 text-white' : 'text-slate-600'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        {!isMechanic && (
          <button
            type="button"
            onClick={openNewJobCard}
            className="h-10 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" /> New Job Card
          </button>
        )}
      </div>

      {/* Job Cards List */}
      {visibleJobCards.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <Wrench className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          <p className="text-sm text-slate-500">No job cards match the selected filter.</p>
          {!isMechanic && (
            <button
              type="button"
              onClick={openNewJobCard}
              className="mt-3 h-10 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
            >
              + Check-in Vehicle
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {visibleJobCards.map((jc) => {
            const extraTotal = (jc.extraWorkItems ?? [])
              .filter((e) => e.approved)
              .reduce((s, e) => s + e.estimatedCost, 0);
            const totalEst = jc.estParts + jc.estLabour + jc.estOutsideWork + extraTotal;

            return (
              <div key={jc.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold text-slate-900">{jc.jobCardNumber}</span>
                      <span className="text-xs text-slate-500">· {jc.vehicleNumber} ({jc.vehicleModel})</span>
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">
                      {jc.customerName} · <span className="font-mono">{jc.customerMobile}</span>
                      {jc.odometer ? ` · ${jc.odometer} km` : ''}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1">
                      <Clock className="w-3 h-3" /> In: {formatISTDateTime(jc.receivedDateTime)}
                      {jc.deliveryDateTime && ` · Delivered: ${formatISTDateTime(jc.deliveryDateTime)}`}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-xs font-bold text-slate-900">{jc.workStatus}</div>
                    <div
                      className={`text-[11px] font-semibold ${
                        jc.approvalStatus === 'Approved'
                          ? 'text-emerald-700'
                          : jc.approvalStatus === 'Rejected'
                            ? 'text-red-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {jc.approvalStatus}
                    </div>
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 border border-slate-100 text-xs space-y-1">
                  <div>
                    <span className="font-semibold text-slate-700">Complaint:</span> {jc.complaint}
                  </div>
                  {jc.vehicleCondition && (
                    <div className="text-slate-600">
                      <span className="font-semibold text-slate-700">Condition:</span> {jc.vehicleCondition}
                    </div>
                  )}
                  <div className="text-slate-600">
                    <span className="font-semibold text-slate-700">Mechanic:</span> {jc.assignedMechanic || 'Unassigned'}
                  </div>
                </div>

                {/* Estimates & Extra Work */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 border-t border-slate-100 pt-2.5">
                  <div>
                    Est: Parts {formatINR(jc.estParts)} · Labour {formatINR(jc.estLabour)} · Outside {formatINR(jc.estOutsideWork)}
                  </div>
                  <div className="font-mono font-bold text-slate-900 tabular-nums">
                    Total Est: {formatINR(totalEst)}
                  </div>
                </div>

                {/* Status Controls */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <select
                    aria-label={`Work status for ${jc.jobCardNumber}`}
                    value={jc.workStatus}
                    onChange={(e) => quickUpdateWorkStatus(jc, e.target.value as JobWorkStatus)}
                    className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                  >
                    {WORK_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        Work: {s}
                      </option>
                    ))}
                  </select>

                  {!isMechanic && (
                    <select
                      aria-label={`Approval status for ${jc.jobCardNumber}`}
                      value={jc.approvalStatus}
                      onChange={(e) => quickUpdateApproval(jc, e.target.value as JobApprovalStatus)}
                      className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                    >
                      {APPROVAL_STATUSES.map((a) => (
                        <option key={a} value={a}>
                          Approval: {a}
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={() => setHistoryVehicle(jc.vehicleNumber)}
                    className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 flex items-center gap-1 cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5" /> Vehicle History
                  </button>

                  {!isMechanic && (
                    <button
                      type="button"
                      onClick={() => openEditJobCard(jc)}
                      className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Edit / Extra Work
                    </button>
                  )}

                  {!isMechanic && (
                    jc.finalBillId ? (
                      <button
                        type="button"
                        onClick={() => {
                          const bill = data.bills.find((b) => b.id === jc.finalBillId);
                          if (bill) {
                            const items = data.billItems.filter((i) => i.billId === bill.id);
                            setBillToPreview({ bill, items });
                          }
                        }}
                        className="h-9 px-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Bill {jc.finalBillNumber} ({jc.paymentStatus})
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setJobCardToBill(jc);
                          setActiveSection('pos');
                        }}
                        className="h-9 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Receipt className="w-3.5 h-3.5" /> Generate Repair Bill
                      </button>
                    )
                  )}

                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => softDeleteRecord('job_cards', jc.id, jc.jobCardNumber)}
                      aria-label={`Delete job card ${jc.jobCardNumber}`}
                      className="h-9 px-2 rounded-lg border border-slate-200 text-red-600 hover:bg-red-50 ml-auto cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* NEW / EDIT JOB CARD MODAL */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingJc ? `Edit Job Card ${editingJc.jobCardNumber}` : 'New Garage Job Card'}
        >
          <form
            onSubmit={handleSaveJobCard}
            className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingJc ? `Edit Job Card ${editingJc.jobCardNumber}` : 'Vehicle Check-In / New Job Card'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                aria-label="Close Job Card Form"
                className="min-h-[40px] min-w-[40px] rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label htmlFor="jc-select-cust" className="block text-xs font-medium text-slate-700 mb-1">
                  Existing Customer (Optional)
                </label>
                <select
                  id="jc-select-cust"
                  value={customerId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setCustomerId(id);
                    const c = activeCustomers.find((x) => x.id === id);
                    if (c) {
                      setCustomerName(c.name);
                      setCustomerMobile(c.mobile);
                      const v = data.vehicles.find((vh) => !vh.deletedAt && vh.customerId === c.id);
                      if (v) {
                        setVehicleNumber(v.vehicleNumber);
                        setVehicleModel(v.model);
                      }
                    }
                  }}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                >
                  <option value="">-- Enter New Customer --</option>
                  {activeCustomers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.mobile})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="jc-cust-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Customer Name *
                </label>
                <input
                  id="jc-cust-name"
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label htmlFor="jc-cust-mobile" className="block text-xs font-medium text-slate-700 mb-1">
                  Mobile Number *
                </label>
                <input
                  id="jc-cust-mobile"
                  type="tel"
                  required
                  value={customerMobile}
                  onChange={(e) => setCustomerMobile(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>

              <div>
                <label htmlFor="jc-veh-num" className="block text-xs font-medium text-slate-700 mb-1">
                  Vehicle Number *
                </label>
                <input
                  id="jc-veh-num"
                  type="text"
                  required
                  value={vehicleNumber}
                  onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                  placeholder="MH12XY4567"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono uppercase"
                />
              </div>

              <div>
                <label htmlFor="jc-veh-model" className="block text-xs font-medium text-slate-700 mb-1">
                  Vehicle Model *
                </label>
                <select
                  id="jc-veh-model"
                  value={vehicleModel}
                  onChange={(e) => setVehicleModel(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                >
                  {data.settings.vehicleModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                  <option value="__custom__">+ Custom Model</option>
                </select>
              </div>

              {vehicleModel === '__custom__' && (
                <div className="sm:col-span-2">
                  <label htmlFor="jc-custom-model" className="block text-xs font-medium text-slate-700 mb-1">
                    Custom Vehicle Model
                  </label>
                  <input
                    id="jc-custom-model"
                    type="text"
                    value={customModel}
                    onChange={(e) => setCustomModel(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              )}

              <div>
                <label htmlFor="jc-odo" className="block text-xs font-medium text-slate-700 mb-1">
                  Odometer Reading (km)
                </label>
                <input
                  id="jc-odo"
                  type="text"
                  value={odometer}
                  onChange={(e) => setOdometer(e.target.value)}
                  placeholder="e.g. 42500"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>

              <div>
                <label htmlFor="jc-mech" className="block text-xs font-medium text-slate-700 mb-1">
                  Assigned Mechanic
                </label>
                <select
                  id="jc-mech"
                  value={assignedMechanic}
                  onChange={(e) => setAssignedMechanic(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                >
                  {mechanics.map((m) => (
                    <option key={m.id} value={m.name}>
                      {m.name} ({m.role})
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="jc-complaint" className="block text-xs font-medium text-slate-700 mb-1">
                  Customer Complaint *
                </label>
                <textarea
                  id="jc-complaint"
                  rows={2}
                  required
                  value={complaint}
                  onChange={(e) => setComplaint(e.target.value)}
                  placeholder="Describe starting trouble, clutch slip, brake noise, oil leak..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="jc-cond" className="block text-xs font-medium text-slate-700 mb-1">
                  Vehicle Condition Notes
                </label>
                <input
                  id="jc-cond"
                  type="text"
                  value={vehicleCondition}
                  onChange={(e) => setVehicleCondition(e.target.value)}
                  placeholder="Fuel level, scratches, mirrors, stepney..."
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                <div>
                  <label htmlFor="jc-est-parts" className="block text-xs font-medium text-slate-700 mb-1">
                    Est. Parts (₹)
                  </label>
                  <input
                    id="jc-est-parts"
                    type="number"
                    min={0}
                    value={estParts}
                    onChange={(e) => setEstParts(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg border border-slate-300 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="jc-est-labour" className="block text-xs font-medium text-slate-700 mb-1">
                    Est. Labour (₹)
                  </label>
                  <input
                    id="jc-est-labour"
                    type="number"
                    min={0}
                    value={estLabour}
                    onChange={(e) => setEstLabour(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg border border-slate-300 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="jc-est-outside" className="block text-xs font-medium text-slate-700 mb-1">
                    Est. Outside (₹)
                  </label>
                  <input
                    id="jc-est-outside"
                    type="number"
                    min={0}
                    value={estOutsideWork}
                    onChange={(e) => setEstOutsideWork(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg border border-slate-300 font-mono text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="jc-approval" className="block text-xs font-medium text-slate-700 mb-1">
                  Customer Approval Status
                </label>
                <select
                  id="jc-approval"
                  value={approvalStatus}
                  onChange={(e) => setApprovalStatus(e.target.value as JobApprovalStatus)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                >
                  {APPROVAL_STATUSES.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="jc-status" className="block text-xs font-medium text-slate-700 mb-1">
                  Work Status
                </label>
                <select
                  id="jc-status"
                  value={workStatus}
                  onChange={(e) => setWorkStatus(e.target.value as JobWorkStatus)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                >
                  {WORK_STATUSES.map((w) => (
                    <option key={w} value={w}>
                      {w}
                    </option>
                  ))}
                </select>
              </div>

              {/* Extra Work After Customer Approval */}
              <div className="sm:col-span-2 pt-2 border-t border-slate-200 space-y-2">
                <div className="text-xs font-bold text-slate-800">Extra Work (Requires Customer Approval)</div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newExtraDesc}
                    onChange={(e) => setNewExtraDesc(e.target.value)}
                    placeholder="Extra work description"
                    className="flex-1 h-9 px-3 rounded-lg border border-slate-300 text-xs"
                  />
                  <input
                    type="number"
                    min={0}
                    value={newExtraCost}
                    onChange={(e) => setNewExtraCost(e.target.value)}
                    placeholder="Est ₹"
                    className="w-24 h-9 px-2.5 rounded-lg border border-slate-300 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newExtraDesc.trim()) return;
                      setExtraWorkItems((prev) => [
                        ...prev,
                        {
                          id: generateId('ew'),
                          description: newExtraDesc.trim(),
                          estimatedCost: Number(newExtraCost) || 0,
                          approved: false,
                        },
                      ]);
                      setNewExtraDesc('');
                      setNewExtraCost('');
                    }}
                    className="h-9 px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                  >
                    + Add
                  </button>
                </div>

                {extraWorkItems.length > 0 && (
                  <div className="space-y-1.5">
                    {extraWorkItems.map((ew) => (
                      <div key={ew.id} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                        <span>
                          {ew.description} · <strong className="font-mono">{formatINR(ew.estimatedCost)}</strong>
                        </span>
                        <label className="flex items-center gap-1.5 font-semibold text-emerald-700">
                          <input
                            type="checkbox"
                            checked={ew.approved}
                            onChange={(e) =>
                              setExtraWorkItems((prev) =>
                                prev.map((x) =>
                                  x.id === ew.id
                                    ? { ...x, approved: e.target.checked, approvedAt: new Date().toISOString() }
                                    : x
                                )
                              )
                            }
                          />
                          <span>Approved</span>
                        </label>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-10 px-5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
              >
                Save Job Card
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PREVIOUS VEHICLE REPAIR HISTORY MODAL */}
      {historyVehicle && vehicleHistoryData && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Repair History for ${historyVehicle}`}
        >
          <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 font-mono">
                Vehicle History · {historyVehicle}
              </h3>
              <button
                type="button"
                onClick={() => setHistoryVehicle(null)}
                aria-label="Close Vehicle History"
                className="min-h-[40px] min-w-[40px] rounded-lg hover:bg-slate-100 flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              <div>
                <h4 className="text-xs font-bold text-slate-500 uppercase mb-2">
                  Job Cards ({vehicleHistoryData.prevJobs.length})
                </h4>
                {vehicleHistoryData.prevJobs.length === 0 ? (
                  <p className="text-xs text-slate-500">No job cards recorded.</p>
                ) : (
                  <div className="space-y-2">
                    {vehicleHistoryData.prevJobs.map((j) => (
                      <div key={j.id} className="p-3 rounded-xl border border-slate-200 text-xs">
                        <div className="flex justify-between font-semibold text-slate-900">
                          <span className="font-mono">{j.jobCardNumber}</span>
                          <span>{j.workStatus}</span>
                        </div>
                        <div className="text-slate-600 mt-1">{j.complaint}</div>
                        <div className="text-slate-400 mt-0.5">{formatISTDateTime(j.receivedDateTime)}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h4 className="text-xs font-bold text-slate-500 uppercase mb-2">
                  Past Repair Bills ({vehicleHistoryData.prevBills.length})
                </h4>
                {vehicleHistoryData.prevBills.length === 0 ? (
                  <p className="text-xs text-slate-500">No finalized bills for this vehicle yet.</p>
                ) : (
                  <div className="space-y-2">
                    {vehicleHistoryData.prevBills.map((b) => (
                      <div key={b.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between text-xs">
                        <div>
                          <div className="font-mono font-bold text-slate-900">{b.billNumber}</div>
                          <div className="text-slate-500">{formatISTDateTime(b.dateTime)} · {b.paymentStatus}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold">{formatINR(b.grandTotal)}</span>
                          <button
                            type="button"
                            onClick={() => {
                              const items = data.billItems.filter((i) => i.billId === b.id);
                              setBillToPreview({ bill: b, items });
                            }}
                            className="px-2.5 py-1 rounded border border-slate-200 font-semibold"
                          >
                            View
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
