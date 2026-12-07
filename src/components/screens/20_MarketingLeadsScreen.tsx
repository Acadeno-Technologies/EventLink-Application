import React, { useEffect, useState } from 'react';
import { AdminLayout } from '../layout/AdminLayout';
import { useEventStore } from '../../store/eventStore';
import {
  fetchMarketingLeadsRemote,
  updateMarketingLeadRemote,
} from '../../utils/supabaseClient';
import { Course, LeadStatus, SpinResult } from '../../types';
import {
  Search,
  Phone,
  Mail,
  Calendar,
  Edit3,
  X,
  Save,
  FileSpreadsheet,
  ExternalLink,
  RefreshCw,
  UserCheck,
  MessageSquare,
} from 'lucide-react';

const LEAD_STATUS_OPTIONS: LeadStatus[] = [
  'New',
  'Pending Call',
  'Contacted',
  'Interested',
  'Not Interested',
  'Follow-up Required',
  'Admission Converted',
  'Closed',
];

function formatINR(val: number) {
  return `₹${Number(val || 0).toLocaleString('en-IN')}`;
}

export const MarketingLeadsScreen: React.FC = () => {
  const { showToast, users } = useEventStore();

  const [loading, setLoading] = useState(true);
  const [leads, setLeads] = useState<SpinResult[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [sheetUrl, setSheetUrl] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [courseFilter, setCourseFilter] = useState('');
  const [discountFilter, setDiscountFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  // Follow-up editor modal state
  const [editingLead, setEditingLead] = useState<SpinResult | null>(null);
  const [leadStatus, setLeadStatus] = useState<LeadStatus>('New');
  const [assignedExecutive, setAssignedExecutive] = useState('');
  const [lastContactedDate, setLastContactedDate] = useState('');
  const [nextFollowupDate, setNextFollowupDate] = useState('');
  const [marketingRemarks, setMarketingRemarks] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const loadLeads = async () => {
    setLoading(true);
    const { data, error } = await fetchMarketingLeadsRemote({
      ...(courseFilter ? { course_id: courseFilter } : {}),
      ...(discountFilter ? { discount: discountFilter } : {}),
      ...(statusFilter ? { lead_status: statusFilter } : {}),
      ...(dateFilter ? { from: dateFilter, to: dateFilter } : {}),
      ...(searchQuery.trim() ? { q: searchQuery.trim() } : {}),
    });

    if (error || !data) {
      showToast(`Failed to load marketing leads: ${error?.message || 'Error'}`);
      setLoading(false);
      return;
    }

    setLeads(data.leads);
    setCourses(data.courses);
    setSheetUrl(data.sheetUrl);
    setLoading(false);
  };

  useEffect(() => {
    loadLeads();
  }, [courseFilter, discountFilter, statusFilter, dateFilter]);

  const openEditor = (lead: SpinResult) => {
    setEditingLead(lead);
    setLeadStatus(lead.lead_status || 'New');
    setAssignedExecutive(lead.assigned_executive || '');
    setLastContactedDate(lead.last_contacted_date || '');
    setNextFollowupDate(lead.next_followup_date || '');
    setMarketingRemarks(lead.marketing_remarks || '');
  };

  const handleSaveLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLead) return;
    setIsSaving(true);
    try {
      const { data, error } = await updateMarketingLeadRemote(editingLead.id, {
        lead_status: leadStatus,
        assigned_executive: assignedExecutive,
        last_contacted_date: lastContactedDate,
        next_followup_date: nextFollowupDate,
        marketing_remarks: marketingRemarks,
      });

      if (error || !data) {
        showToast(`Failed to update lead: ${error?.message || 'Server error'}`);
        return;
      }

      setLeads((prev) => prev.map((l) => (l.id === data.id ? data : l)));
      setEditingLead(null);
      showToast('Lead updated & synced to Google Sheets');
    } finally {
      setIsSaving(false);
    }
  };

  const displayedLeads = leads.filter((l) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      l.student_name.toLowerCase().includes(q) ||
      l.phone_number.toLowerCase().includes(q) ||
      l.email.toLowerCase().includes(q) ||
      l.registration_code.toLowerCase().includes(q) ||
      l.coupon_code.toLowerCase().includes(q) ||
      l.course_name.toLowerCase().includes(q)
    );
  });

  const newOrPendingCount = leads.filter((l) => l.lead_status === 'New' || l.lead_status === 'Pending Call').length;
  const interestedCount = leads.filter((l) => l.lead_status === 'Interested' || l.lead_status === 'Follow-up Required').length;
  const convertedCount = leads.filter((l) => l.lead_status === 'Admission Converted').length;

  const uniqueDiscounts = Array.from(new Set(leads.map((l) => l.winning_discount_percentage))).sort((a, b) => a - b);

  return (
    <AdminLayout
      activeNav="marketing_leads"
      pageTitle="Marketing Lead Management"
      pageSubtitle="Follow up with Spin & Win discount winners, assign executives, log call remarks, and sync changes to Google Sheets."
      headerAction={
        <div className="flex items-center gap-2">
          {sheetUrl && (
            <a
              href={sheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Open Google Sheet</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
          <button
            type="button"
            onClick={loadLeads}
            className="h-9 px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      }
    >
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase text-slate-500">Total Leads</div>
          <div className="text-2xl font-black text-slate-900 mt-1">{leads.length}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Completed Spin & Win offers</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase text-slate-500">New / Pending Call</div>
          <div className="text-2xl font-black text-amber-600 mt-1">{newOrPendingCount}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Awaiting outreach</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase text-slate-500">Interested / Follow-up</div>
          <div className="text-2xl font-black text-[#1463FF] mt-1">{interestedCount}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Active admission pipeline</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase text-slate-500">Admission Converted</div>
          <div className="text-2xl font-black text-emerald-600 mt-1">{convertedCount}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Confirmed enrollments</div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs mb-5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, phone, email, Reg ID, or coupon..."
              className="w-full h-9.5 pl-9 pr-3 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#1463FF]/20"
            />
          </div>

          <select
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
            className="h-9.5 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700"
          >
            <option value="">All Courses</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>

          <select
            value={discountFilter}
            onChange={(e) => setDiscountFilter(e.target.value)}
            className="h-9.5 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700"
          >
            <option value="">All Discounts</option>
            {uniqueDiscounts.map((d) => (
              <option key={d} value={String(d)}>{d}% OFF</option>
            ))}
          </select>

          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="h-9.5 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700"
            title="Filter by spin date"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setStatusFilter('')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
              statusFilter === '' ? 'bg-[#1463FF] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            All Statuses
          </button>
          {LEAD_STATUS_OPTIONS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                statusFilter === st ? 'bg-[#1463FF] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Leads Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold border-b border-slate-100">
              <tr>
                <th className="px-4 py-3">Student & Contact</th>
                <th className="px-4 py-3">Course & Offer</th>
                <th className="px-4 py-3">Fee Summary</th>
                <th className="px-4 py-3">Coupon</th>
                <th className="px-4 py-3">Follow-up & Executive</th>
                <th className="px-4 py-3">Lead Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    Loading marketing leads...
                  </td>
                </tr>
              ) : displayedLeads.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    No matching Spin & Win leads found.
                  </td>
                </tr>
              ) : (
                displayedLeads.map((lead) => (
                  <tr key={lead.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900">{lead.student_name}</div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                        <Phone className="w-3 h-3 text-slate-400" />
                        <span>{lead.phone_number}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-1">
                        <Mail className="w-3 h-3 text-slate-400" />
                        <span>{lead.email}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-800">{lead.course_name}</div>
                      <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 font-bold text-[11px]">
                        {lead.winning_discount_percentage}% OFF
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-[11px] text-slate-400 line-through">{formatINR(lead.original_course_fee)}</div>
                      <div className="font-black text-[#1463FF] text-sm">{formatINR(lead.final_course_fee)}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-mono font-bold text-slate-800">{lead.coupon_code}</div>
                      <div className="text-[10px] text-slate-400 font-mono">{lead.registration_code}</div>
                    </td>
                    <td className="px-4 py-3 text-[11px] text-slate-600 space-y-0.5">
                      <div>
                        <strong>Exec:</strong> {lead.assigned_executive || 'Unassigned'}
                      </div>
                      {lead.next_followup_date && (
                        <div className="flex items-center gap-1 text-blue-700 font-semibold">
                          <Calendar className="w-3 h-3" />
                          <span>Next: {lead.next_followup_date}</span>
                        </div>
                      )}
                      {lead.marketing_remarks && (
                        <div className="text-slate-500 truncate max-w-[180px]" title={lead.marketing_remarks}>
                          “{lead.marketing_remarks}”
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                          lead.lead_status === 'Admission Converted'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : lead.lead_status === 'Interested' || lead.lead_status === 'Follow-up Required'
                              ? 'bg-blue-50 text-blue-700 border-blue-200'
                              : lead.lead_status === 'Not Interested' || lead.lead_status === 'Closed'
                                ? 'bg-slate-100 text-slate-600 border-slate-200'
                                : 'bg-amber-50 text-amber-700 border-amber-200'
                        }`}
                      >
                        {lead.lead_status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openEditor(lead)}
                        className="h-8 px-3 rounded-lg bg-[#F0F5FF] hover:bg-blue-100 text-[#1463FF] border border-blue-200 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Update Lead</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Follow-up Modal */}
      {editingLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <form
            onSubmit={handleSaveLead}
            className="bg-white rounded-2xl max-w-lg w-full border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Update Marketing Lead — {editingLead.student_name}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {editingLead.course_name} • {editingLead.winning_discount_percentage}% OFF • Final: {formatINR(editingLead.final_course_fee)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingLead(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Lead Status</label>
                  <select
                    value={leadStatus}
                    onChange={(e) => setLeadStatus(e.target.value as LeadStatus)}
                    className="w-full h-9.5 px-3 border border-slate-200 rounded-xl font-semibold text-slate-800"
                  >
                    {LEAD_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1 flex items-center gap-1">
                    <UserCheck className="w-3.5 h-3.5 text-[#1463FF]" />
                    <span>Assigned Marketing Executive</span>
                  </label>
                  <input
                    type="text"
                    list="marketing-exec-list"
                    placeholder="Enter executive name..."
                    value={assignedExecutive}
                    onChange={(e) => setAssignedExecutive(e.target.value)}
                    className="w-full h-9.5 px-3 border border-slate-200 rounded-xl"
                  />
                  <datalist id="marketing-exec-list">
                    {users.map((u) => (
                      <option key={u.id} value={u.name} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Last Contacted Date</label>
                  <input
                    type="date"
                    value={lastContactedDate}
                    onChange={(e) => setLastContactedDate(e.target.value)}
                    className="w-full h-9.5 px-3 border border-slate-200 rounded-xl"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Next Follow-up Date</label>
                  <input
                    type="date"
                    value={nextFollowupDate}
                    onChange={(e) => setNextFollowupDate(e.target.value)}
                    className="w-full h-9.5 px-3 border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1 flex items-center gap-1">
                  <MessageSquare className="w-3.5 h-3.5 text-[#1463FF]" />
                  <span>Follow-up & Call Remarks</span>
                </label>
                <textarea
                  rows={3}
                  value={marketingRemarks}
                  onChange={(e) => setMarketingRemarks(e.target.value)}
                  placeholder="Enter call notes, student interest level, callback time..."
                  className="w-full p-3 border border-slate-200 rounded-xl resize-y"
                />
              </div>
            </div>

            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setEditingLead(null)}
                className="h-9 px-4 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="h-9 px-4 rounded-xl bg-[#1463FF] hover:bg-[#0E4ED8] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isSaving ? 'Saving & Syncing...' : 'Save & Sync Sheet'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </AdminLayout>
  );
};
