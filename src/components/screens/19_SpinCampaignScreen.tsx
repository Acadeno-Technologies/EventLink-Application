import React, { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { AdminLayout } from '../layout/AdminLayout';
import { useEventStore } from '../../store/eventStore';
import {
  createCourseRemote,
  createSpinOptionRemote,
  deleteCourseRemote,
  deleteSpinOptionRemote,
  fetchSpinAdminOverviewRemote,
  retrySpinSheetSyncRemote,
  updateCourseRemote,
  updateSpinGlobalConfigRemote,
  updateSpinOptionRemote,
} from '../../utils/supabaseClient';
import { Course, SpinCampaignConfig, SpinDiscountOption, SpinResult } from '../../types';
import {
  Sparkles,
  Plus,
  Trash2,
  Edit3,
  Check,
  X,
  FileSpreadsheet,
  ExternalLink,
  RefreshCw,
  Download,
  Search,
  ToggleLeft,
  ToggleRight,
  Percent,
  BookOpen,
  Award,
} from 'lucide-react';

function formatINR(val: number) {
  return `₹${Number(val || 0).toLocaleString('en-IN')}`;
}

export const SpinCampaignScreen: React.FC = () => {
  const { events, showToast } = useEventStore();

  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<SpinCampaignConfig>({ id: null, is_enabled: true });
  const [courses, setCourses] = useState<Course[]>([]);
  const [options, setOptions] = useState<SpinDiscountOption[]>([]);
  const [results, setResults] = useState<SpinResult[]>([]);
  const [stats, setStats] = useState({
    totalSpins: 0,
    totalOriginalValue: 0,
    totalDiscountGiven: 0,
    totalFinalValue: 0,
    syncedCount: 0,
    pendingCount: 0,
    failedCount: 0,
    convertedCount: 0,
  });

  const [activeTab, setActiveTab] = useState<'results' | 'wheel' | 'courses'>('results');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);

  // Add / Edit Course state
  const [newCourseName, setNewCourseName] = useState('');
  const [newCourseFee, setNewCourseFee] = useState('20000');
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [editCourseName, setEditCourseName] = useState('');
  const [editCourseFee, setEditCourseFee] = useState('');

  // Add / Edit Discount Option state
  const [newOptPct, setNewOptPct] = useState('15');
  const [newOptLabel, setNewOptLabel] = useState('');
  const [newOptWeight, setNewOptWeight] = useState('15');
  const [newOptMaxWinners, setNewOptMaxWinners] = useState('');
  const [newOptCourseId, setNewOptCourseId] = useState('');
  const [newOptEventId, setNewOptEventId] = useState('');
  const [newOptColor, setNewOptColor] = useState('#2563EB');

  const [editingOptId, setEditingOptId] = useState<string | null>(null);
  const [editOptData, setEditOptData] = useState<Partial<SpinDiscountOption>>({});

  const loadOverview = async () => {
    setLoading(true);
    const { data, error } = await fetchSpinAdminOverviewRemote();
    if (error || !data) {
      showToast(`Failed to load Spin & Win campaign data: ${error?.message || 'Error'}`);
      setLoading(false);
      return;
    }
    setConfig(data.config);
    setCourses(data.courses);
    setOptions(data.options);
    setResults(data.results);
    setStats(data.stats);
    setLoading(false);
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const handleToggleGlobal = async () => {
    const nextState = !config.is_enabled;
    const { data, error } = await updateSpinGlobalConfigRemote(nextState);
    if (error || !data) {
      showToast(`Failed to update campaign status: ${error?.message || 'Error'}`);
      return;
    }
    setConfig((prev) => ({ ...prev, is_enabled: data.is_enabled }));
    showToast(nextState ? 'Spin & Win Campaign Enabled' : 'Spin & Win Campaign Disabled');
  };

  const handleRetrySheetSync = async () => {
    setIsSyncing(true);
    try {
      const { data, error } = await retrySpinSheetSyncRemote();
      if (error || !data) {
        showToast(`Sync failed: ${error?.message || 'Server error'}`);
        return;
      }
      if (data.skipped) {
        showToast(data.reason || 'Google Sheets credentials not configured.');
      } else if (data.error) {
        showToast(`⚠️ ${data.error}`);
      } else {
        showToast(`Synced ${data.synced || 0} leads to Google Sheets${data.failed ? ` (${data.failed} failed)` : ''}`);
      }
      await loadOverview();
    } finally {
      setIsSyncing(false);
    }
  };

  const handleAddCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCourseName.trim()) return;
    const { error } = await createCourseRemote({
      name: newCourseName.trim(),
      original_fee: Number(newCourseFee) || 0,
      is_active: true,
      spin_enabled: true,
    });
    if (error) {
      showToast(`Error creating course: ${error.message}`);
      return;
    }
    setNewCourseName('');
    setNewCourseFee('20000');
    showToast('Course added successfully');
    await loadOverview();
  };

  const handleSaveCourseEdit = async (courseId: string) => {
    const { error } = await updateCourseRemote(courseId, {
      name: editCourseName.trim(),
      original_fee: Number(editCourseFee) || 0,
    });
    if (error) {
      showToast(`Error updating course: ${error.message}`);
      return;
    }
    setEditingCourseId(null);
    showToast('Course updated');
    await loadOverview();
  };

  const handleDeleteCourse = async (courseId: string) => {
    await deleteCourseRemote(courseId);
    showToast('Course deleted');
    await loadOverview();
  };

  const handleAddOption = async (e: React.FormEvent) => {
    e.preventDefault();
    const pct = Number(newOptPct);
    if (isNaN(pct) || pct < 0 || pct > 100) {
      showToast('Discount percentage must be 0–100');
      return;
    }
    const { error } = await createSpinOptionRemote({
      label: newOptLabel.trim() || `${pct}% OFF`,
      discount_percentage: pct,
      probability_weight: Number(newOptWeight) || 10,
      max_winners: newOptMaxWinners ? Number(newOptMaxWinners) : null,
      course_id: newOptCourseId || null,
      event_id: newOptEventId || null,
      color: newOptColor,
      is_enabled: true,
      sort_order: options.length + 1,
    });
    if (error) {
      showToast(`Error adding discount option: ${error.message}`);
      return;
    }
    setNewOptLabel('');
    setNewOptMaxWinners('');
    showToast('Discount slice added to wheel');
    await loadOverview();
  };

  const handleSaveOptionEdit = async (optId: string) => {
    const { error } = await updateSpinOptionRemote(optId, editOptData);
    if (error) {
      showToast(`Error updating discount slice: ${error.message}`);
      return;
    }
    setEditingOptId(null);
    showToast('Discount option updated');
    await loadOverview();
  };

  const handleToggleOptionEnabled = async (opt: SpinDiscountOption) => {
    await updateSpinOptionRemote(opt.id, { is_enabled: !opt.is_enabled });
    await loadOverview();
  };

  const handleDeleteOption = async (optId: string) => {
    await deleteSpinOptionRemote(optId);
    showToast('Discount option removed');
    await loadOverview();
  };

  const filteredResults = results.filter((r) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      r.student_name.toLowerCase().includes(q) ||
      r.email.toLowerCase().includes(q) ||
      r.phone_number.toLowerCase().includes(q) ||
      r.registration_code.toLowerCase().includes(q) ||
      r.coupon_code.toLowerCase().includes(q) ||
      r.course_name.toLowerCase().includes(q)
    );
  });

  const handleExportExcel = () => {
    const rows = filteredResults.map((r) => ({
      'Registration ID': r.registration_code,
      'Student Name': r.student_name,
      'Phone Number': r.phone_number,
      Email: r.email,
      'Event Name': r.event_name,
      'Course Name': r.course_name,
      'Original Fee': r.original_course_fee,
      'Discount %': `${r.winning_discount_percentage}%`,
      'Discount Amount': r.discount_amount,
      'Final Fee': r.final_course_fee,
      'Amount Saved': r.amount_saved,
      'Coupon Code': r.coupon_code,
      'Lead Status': r.lead_status,
      'Sheet Sync': r.google_sheet_sync_status,
      'Spin Date': r.spin_timestamp,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Spin & Win Results');
    XLSX.writeFile(wb, `spin-win-campaign-results-${new Date().toISOString().slice(0, 10)}.xlsx`);
    showToast(`Exported ${rows.length} Spin & Win records to Excel`);
  };

  const handleExportCsv = () => {
    const headers = [
      'Registration ID', 'Student Name', 'Phone Number', 'Email', 'Event Name',
      'Course Name', 'Original Fee', 'Discount %', 'Discount Amount', 'Final Fee',
      'Coupon Code', 'Lead Status', 'Sheet Sync', 'Spin Date',
    ];
    const lines = [
      headers.join(','),
      ...filteredResults.map((r) =>
        [
          r.registration_code,
          r.student_name,
          r.phone_number,
          r.email,
          r.event_name,
          r.course_name,
          r.original_course_fee,
          `${r.winning_discount_percentage}%`,
          r.discount_amount,
          r.final_course_fee,
          r.coupon_code,
          r.lead_status,
          r.google_sheet_sync_status,
          r.spin_timestamp,
        ]
          .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `spin-win-results-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${filteredResults.length} records to CSV`);
  };

  return (
    <AdminLayout
      activeNav="spin_campaign"
      pageTitle="Spin & Win Campaign Management"
      pageSubtitle="Configure course fees, discount wheel probabilities, winner caps, and review Google Sheets sync status."
      headerAction={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleToggleGlobal}
            className={`h-9 px-3.5 rounded-xl text-xs font-bold flex items-center gap-2 border transition-colors cursor-pointer ${
              config.is_enabled
                ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-600 border-slate-300'
            }`}
          >
            {config.is_enabled ? <ToggleRight className="w-4 h-4" /> : <ToggleLeft className="w-4 h-4" />}
            <span>{config.is_enabled ? 'Campaign Enabled' : 'Campaign Disabled'}</span>
          </button>

          {config.google_sheet_url && (
            <a
              href={config.google_sheet_url}
              target="_blank"
              rel="noopener noreferrer"
              className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Open Leads Sheet</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}

          <button
            type="button"
            disabled={isSyncing}
            onClick={handleRetrySheetSync}
            className="h-9 px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>Sync Sheet ({stats.pendingCount + stats.failedCount} pending)</span>
          </button>
        </div>
      }
    >
      {/* Headline Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase text-slate-500">Total Spins</div>
          <div className="text-2xl font-black text-slate-900 mt-1">{stats.totalSpins}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">{stats.convertedCount} admission conversions</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase text-slate-500">Final Payable Value</div>
          <div className="text-2xl font-black text-[#1463FF] mt-1">{formatINR(stats.totalFinalValue)}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Original: {formatINR(stats.totalOriginalValue)}</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase text-slate-500">Total Discount Offered</div>
          <div className="text-2xl font-black text-amber-600 mt-1">{formatINR(stats.totalDiscountGiven)}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Across {courses.length} active courses</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase text-slate-500">Google Sheets Sync</div>
          <div className="text-2xl font-black text-emerald-600 mt-1">
            {stats.syncedCount}/{stats.totalSpins}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {stats.failedCount > 0 ? `${stats.failedCount} failed • ${stats.pendingCount} pending` : `${stats.pendingCount} pending`}
          </div>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-1.5 shadow-xs mb-6 flex items-center gap-1.5 overflow-x-auto">
        {[
          { id: 'results', label: `Spin Results & Leads (${results.length})`, icon: Award },
          { id: 'wheel', label: `Discount Wheel Setup (${options.length})`, icon: Percent },
          { id: 'courses', label: `Courses & Fees (${courses.length})`, icon: BookOpen },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id as any)}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 whitespace-nowrap cursor-pointer transition-all ${
                activeTab === t.id ? 'bg-[#1463FF] text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500">
          Loading Spin & Win campaign data...
        </div>
      ) : activeTab === 'results' ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by student name, phone, email, Reg ID, or coupon..."
                className="w-full h-9 pl-9 pr-3 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#1463FF]/20"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportCsv}
                className="h-9 px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Export Excel</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold border-b border-slate-100">
                <tr>
                  <th className="px-4 py-3">Reg ID & Student</th>
                  <th className="px-4 py-3">Course</th>
                  <th className="px-4 py-3">Original Fee</th>
                  <th className="px-4 py-3">Discount Won</th>
                  <th className="px-4 py-3">Final Fee</th>
                  <th className="px-4 py-3">Coupon</th>
                  <th className="px-4 py-3">Lead Status</th>
                  <th className="px-4 py-3">Sheet Sync</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredResults.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                      No Spin & Win results recorded yet.
                    </td>
                  </tr>
                ) : (
                  filteredResults.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-900">{r.student_name}</div>
                        <div className="text-[11px] text-slate-500 font-mono">{r.registration_code}</div>
                        <div className="text-[11px] text-slate-400">{r.phone_number} • {r.email}</div>
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-700">{r.course_name}</td>
                      <td className="px-4 py-3 text-slate-500">{formatINR(r.original_course_fee)}</td>
                      <td className="px-4 py-3">
                        <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 font-bold">
                          {r.winning_discount_percentage}% OFF (-{formatINR(r.discount_amount)})
                        </span>
                      </td>
                      <td className="px-4 py-3 font-black text-[#1463FF]">{formatINR(r.final_course_fee)}</td>
                      <td className="px-4 py-3 font-mono font-bold text-slate-800">{r.coupon_code}</td>
                      <td className="px-4 py-3">
                        <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-semibold text-[11px]">
                          {r.lead_status}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          title={r.google_sheet_error || ''}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            r.google_sheet_sync_status === 'SYNCED'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : r.google_sheet_sync_status === 'FAILED'
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-amber-50 text-amber-700 border-amber-200'
                          }`}
                        >
                          {r.google_sheet_sync_status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : activeTab === 'wheel' ? (
        <div className="space-y-5">
          {/* Add Discount Option Form */}
          <form onSubmit={handleAddOption} className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#1463FF]" />
              <span>Add Discount Wheel Option</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Discount % *</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  required
                  value={newOptPct}
                  onChange={(e) => setNewOptPct(e.target.value)}
                  className="w-full h-9 px-3 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Label</label>
                <input
                  type="text"
                  placeholder={`${newOptPct || 0}% OFF`}
                  value={newOptLabel}
                  onChange={(e) => setNewOptLabel(e.target.value)}
                  className="w-full h-9 px-3 border border-slate-200 rounded-xl text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Weight *</label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  required
                  value={newOptWeight}
                  onChange={(e) => setNewOptWeight(e.target.value)}
                  className="w-full h-9 px-3 border border-slate-200 rounded-xl text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Max Winners</label>
                <input
                  type="number"
                  min={1}
                  placeholder="Unlimited"
                  value={newOptMaxWinners}
                  onChange={(e) => setNewOptMaxWinners(e.target.value)}
                  className="w-full h-9 px-3 border border-slate-200 rounded-xl text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Course Scope</label>
                <select
                  value={newOptCourseId}
                  onChange={(e) => setNewOptCourseId(e.target.value)}
                  className="w-full h-9 px-2 border border-slate-200 rounded-xl text-xs"
                >
                  <option value="">All Courses</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Event Scope</label>
                <select
                  value={newOptEventId}
                  onChange={(e) => setNewOptEventId(e.target.value)}
                  className="w-full h-9 px-2 border border-slate-200 rounded-xl text-xs"
                >
                  <option value="">All Events</option>
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>{ev.name}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-end gap-2">
                <input
                  type="color"
                  value={newOptColor}
                  onChange={(e) => setNewOptColor(e.target.value)}
                  className="h-9 w-10 rounded-lg border border-slate-200 cursor-pointer"
                  title="Slice color"
                />
                <button
                  type="submit"
                  className="flex-1 h-9 px-3 rounded-xl bg-[#1463FF] hover:bg-[#0E4ED8] text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
            </div>
          </form>

          {/* Existing Discount Options Table */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold border-b border-slate-100">
                  <tr>
                    <th className="px-4 py-3">Slice</th>
                    <th className="px-4 py-3">Discount %</th>
                    <th className="px-4 py-3">Probability Weight</th>
                    <th className="px-4 py-3">Scope</th>
                    <th className="px-4 py-3">Winners / Limit</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {options.map((opt) => {
                    const isEditing = editingOptId === opt.id;
                    const courseName = courses.find((c) => c.id === opt.course_id)?.name;
                    const eventName = events.find((e) => e.id === opt.event_id)?.name;
                    return (
                      <tr key={opt.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="w-3.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: opt.color || '#2563EB' }} />
                            {isEditing ? (
                              <input
                                type="text"
                                value={editOptData.label ?? opt.label}
                                onChange={(e) => setEditOptData((d) => ({ ...d, label: e.target.value }))}
                                className="h-8 px-2 border border-slate-300 rounded-lg text-xs w-28"
                              />
                            ) : (
                              <span className="font-bold text-slate-900">{opt.label}</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          {isEditing ? (
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={editOptData.discount_percentage ?? opt.discount_percentage}
                              onChange={(e) => setEditOptData((d) => ({ ...d, discount_percentage: Number(e.target.value) }))}
                              className="h-8 px-2 border border-slate-300 rounded-lg text-xs w-20"
                            />
                          ) : (
                            <span className="font-bold text-[#1463FF]">{opt.discount_percentage}%</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {isEditing ? (
                            <input
                              type="number"
                              min={0}
                              step="0.5"
                              value={editOptData.probability_weight ?? opt.probability_weight}
                              onChange={(e) => setEditOptData((d) => ({ ...d, probability_weight: Number(e.target.value) }))}
                              className="h-8 px-2 border border-slate-300 rounded-lg text-xs w-20"
                            />
                          ) : (
                            <span>{opt.probability_weight}</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-[11px] text-slate-500">
                          {courseName || eventName ? `${eventName || 'All Events'} • ${courseName || 'All Courses'}` : 'Global (All)'}
                        </td>
                        <td className="px-4 py-3">
                          {isEditing ? (
                            <input
                              type="number"
                              min={1}
                              placeholder="Unlimited"
                              value={editOptData.max_winners ?? ''}
                              onChange={(e) =>
                                setEditOptData((d) => ({
                                  ...d,
                                  max_winners: e.target.value === '' ? null : Number(e.target.value),
                                }))
                              }
                              className="h-8 px-2 border border-slate-300 rounded-lg text-xs w-24"
                            />
                          ) : (
                            <span>
                              {opt.current_winners || 0} / {opt.max_winners != null ? opt.max_winners : '∞'}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => handleToggleOptionEnabled(opt)}
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border cursor-pointer ${
                              opt.is_enabled
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-100 text-slate-500 border-slate-200'
                            }`}
                          >
                            {opt.is_enabled ? 'Enabled' : 'Disabled'}
                          </button>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {isEditing ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleSaveOptionEdit(opt.id)}
                                  className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                                  title="Save"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingOptId(null)}
                                  className="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 cursor-pointer"
                                  title="Cancel"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingOptId(opt.id);
                                    setEditOptData({
                                      label: opt.label,
                                      discount_percentage: opt.discount_percentage,
                                      probability_weight: opt.probability_weight,
                                      max_winners: opt.max_winners,
                                    });
                                  }}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                                  title="Edit"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteOption(opt.id)}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  title="Delete"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Add Course Form */}
          <form onSubmit={handleAddCourse} className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#1463FF]" />
              <span>Add Course & Original Fee</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-6">
                <input
                  type="text"
                  required
                  placeholder="Course Name (e.g. Python Full Stack Development)"
                  value={newCourseName}
                  onChange={(e) => setNewCourseName(e.target.value)}
                  className="w-full h-10 px-3.5 border border-slate-200 rounded-xl text-xs font-medium"
                />
              </div>
              <div className="sm:col-span-4">
                <input
                  type="number"
                  min={0}
                  required
                  placeholder="Original Course Fee (₹)"
                  value={newCourseFee}
                  onChange={(e) => setNewCourseFee(e.target.value)}
                  className="w-full h-10 px-3.5 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  className="w-full h-10 rounded-xl bg-[#1463FF] hover:bg-[#0E4ED8] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Course</span>
                </button>
              </div>
            </div>
          </form>

          {/* Courses Table */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold border-b border-slate-100">
                <tr>
                  <th className="px-4 py-3">Course Name</th>
                  <th className="px-4 py-3">Original Course Fee</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {courses.map((course) => {
                  const isEditing = editingCourseId === course.id;
                  return (
                    <tr key={course.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editCourseName}
                            onChange={(e) => setEditCourseName(e.target.value)}
                            className="h-8 px-2.5 border border-slate-300 rounded-lg text-xs w-full max-w-xs"
                          />
                        ) : (
                          <span className="font-bold text-slate-900">{course.name}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {isEditing ? (
                          <input
                            type="number"
                            min={0}
                            value={editCourseFee}
                            onChange={(e) => setEditCourseFee(e.target.value)}
                            className="h-8 px-2.5 border border-slate-300 rounded-lg text-xs w-32"
                          />
                        ) : (
                          <span className="font-bold text-[#1463FF]">{formatINR(course.original_fee)}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={async () => {
                            await updateCourseRemote(course.id, { is_active: !course.is_active });
                            await loadOverview();
                          }}
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border cursor-pointer ${
                            course.is_active
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-500 border-slate-200'
                          }`}
                        >
                          {course.is_active ? 'Active' : 'Inactive'}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleSaveCourseEdit(course.id)}
                                className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingCourseId(null)}
                                className="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCourseId(course.id);
                                  setEditCourseName(course.name);
                                  setEditCourseFee(String(course.original_fee));
                                }}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteCourse(course.id)}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </AdminLayout>
  );
};
