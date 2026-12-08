import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Columns3,
  Download,
  Edit3,
  FileSpreadsheet,
  List,
  PackageCheck,
  Phone,
  Plus,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { BootstrapPayload, Lead, LeadStage, UserRole } from '../types';
import { formatINR } from '../utils/istDate';

interface LeadsAndSurveysViewProps {
  data: BootstrapPayload;
  activeRole: UserRole;
  actualRole: UserRole;
  onCreateLead: (payload: any) => Promise<void>;
  onBulkImportLeads: (payload: {
    rows: Array<{
      businessName: string;
      contactPerson?: string;
      phone: string;
      cityZone?: string;
      leadType?: string;
      source?: string;
      notes?: string;
    }>;
    optInSource?: string;
    defaultSource?: string;
  }) => Promise<{ inserted: number; skippedDuplicates: number; skippedInvalid: number }>;
  onLogLeadSample: (
    leadId: string,
    payload: {
      productId: number;
      fragrance: string;
      sampleQty: number;
      unitLabel: string;
      notes?: string;
      sampleDate?: string;
    }
  ) => Promise<any>;
  onUpdateLeadStage: (
    leadId: string,
    payload: {
      stage: LeadStage;
      nextFollowupDate?: string | null;
      competitorNotes?: string | null;
    }
  ) => Promise<any>;
  onCreateSurvey: (payload: any) => Promise<void>;
}

interface ParsedImportRow {
  businessName: string;
  contactPerson: string;
  phone: string;
  cityZone: string;
  leadType: string;
  source: string;
  notes: string;
}

function parseCSVText(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let inQuotes = false;
  const clean = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cur.trim());
      cur = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i++;
      row.push(cur.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      cur = '';
    } else if (ch === '\n') {
      row.push(cur.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      cur = '';
    } else {
      cur += ch;
    }
  }
  row.push(cur.trim());
  if (row.some((cell) => cell !== '')) rows.push(row);
  return rows;
}

function mapSpreadsheetRows(rawRows: unknown[][]): ParsedImportRow[] {
  if (rawRows.length < 2) return [];
  const headers = rawRows[0].map((h) =>
    String(h ?? '')
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, '_')
  );

  const findCol = (aliases: string[]) =>
    headers.findIndex((h) => aliases.some((a) => h === a || h.includes(a)));

  const idxName = findCol(['business_name', 'shop_name', 'agency', 'party_name', 'business', 'name']);
  const idxContact = findCol(['contact_person', 'contact', 'owner_name']);
  const idxPhone = findCol(['phone', 'mobile', 'whatsapp', 'contact_no']);
  const idxZone = findCol(['city_zone', 'city', 'zone', 'area', 'location']);
  const idxType = findCol(['lead_type', 'type', 'tier', 'category']);
  const idxSource = findCol(['source', 'channel']);
  const idxNotes = findCol(['notes', 'competitor_notes', 'inquiry', 'remarks']);

  const parsed: ParsedImportRow[] = [];
  for (let i = 1; i < rawRows.length; i++) {
    const r = rawRows[i];
    if (!Array.isArray(r) || r.every((c) => c === null || c === undefined || String(c).trim() === '')) {
      continue;
    }
    const cell = (idx: number, fallbackIdx: number) => {
      const target = idx >= 0 ? idx : fallbackIdx;
      return String(r[target] ?? '').trim();
    };
    const businessName = cell(idxName, 0);
    const contactPerson = idxContact >= 0 ? cell(idxContact, 1) : idxName < 0 ? cell(-1, 1) : '';
    const phone = cell(idxPhone, 2);
    const cityZone = cell(idxZone, 3);
    const leadType = cell(idxType, 4);
    const source = cell(idxSource, 5);
    const notes = cell(idxNotes, 6);
    if (!businessName && !phone) continue;
    parsed.push({
      businessName,
      contactPerson,
      phone,
      cityZone,
      leadType,
      source,
      notes,
    });
  }
  return parsed;
}

const STAGES: LeadStage[] = [
  'New Lead',
  'Contacted',
  'Sample Sent',
  'Negotiation',
  'Converted',
  'Lost',
];

const SOURCES = ['IndiaMART', 'Meta Ad', 'WhatsApp', 'Website', 'Field Survey'];

export const LeadsAndSurveysView: React.FC<LeadsAndSurveysViewProps> = ({
  data,
  activeRole,
  actualRole,
  onCreateLead,
  onBulkImportLeads,
  onLogLeadSample,
  onUpdateLeadStage,
  onCreateSurvey,
}) => {
  const [subTab, setSubTab] = useState<'pipeline' | 'samples' | 'surveys'>('pipeline');
  const [leadViewMode, setLeadViewMode] = useState<'list' | 'kanban'>('list');
  const [sourceFilter, setSourceFilter] = useState<string>('All');
  const [stageFilter, setStageFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Bulk Excel/CSV importer state
  const [showImportModal, setShowImportModal] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [importRows, setImportRows] = useState<ParsedImportRow[]>([]);
  const [importOptIn, setImportOptIn] = useState('Cold_Scrape');
  const [importDefaultSource, setImportDefaultSource] = useState('Field Survey');
  const [importingBusy, setImportingBusy] = useState(false);

  // Sample drop modal state (non-inventory tracking)
  const [sampleLead, setSampleLead] = useState<Lead | null>(null);
  const [sampleForm, setSampleForm] = useState(() => {
    const firstProd = data.products[0];
    return {
      productId: firstProd?.id || 1,
      fragrance: firstProd?.fragrances?.[0] || 'Standard',
      sampleQty: 1,
      unitLabel: 'Sample Pack',
      sampleDate: data.dateIST,
      notes: '',
    };
  });
  const [savingSample, setSavingSample] = useState(false);
  const [sampleDateFilter, setSampleDateFilter] = useState<'today' | 'all'>('today');

  const [editingLead, setEditingLead] = useState<{
    id: string;
    stage: LeadStage;
    nextFollowupDate: string;
    competitorNotes: string;
  } | null>(null);

  const [leadForm, setLeadForm] = useState({
    businessName: '',
    contactPerson: '',
    phone: '',
    cityZone: '',
    leadType: 'wholesaler',
    customLeadType: '',
    source: 'IndiaMART',
    nextFollowupDate: data.dateIST,
    competitorNotes: '',
  });
  const [addingLead, setAddingLead] = useState(false);

  const [surveyForm, setSurveyForm] = useState({
    zone: '',
    competitorBrand: '',
    packSize: '100 Gm Zipper',
    price: '',
    scheme: '',
    notes: '',
  });
  const [addingSurvey, setAddingSurvey] = useState(false);

  const filteredLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return data.leads.filter((l) => {
      if (sourceFilter !== 'All' && l.source !== sourceFilter) return false;
      if (stageFilter === 'Follow-up Due') {
        if (!l.nextFollowupDate || l.nextFollowupDate > data.dateIST) return false;
        if (l.stage === 'Converted' || l.stage === 'Lost') return false;
      } else if (stageFilter !== 'All' && l.stage !== stageFilter) {
        return false;
      }
      if (q) {
        return (
          l.businessName.toLowerCase().includes(q) ||
          l.phone.toLowerCase().includes(q) ||
          l.cityZone.toLowerCase().includes(q) ||
          (l.contactPerson || '').toLowerCase().includes(q) ||
          (l.competitorNotes || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [data.leads, sourceFilter, stageFilter, searchQuery, data.dateIST]);

  const sourceCounts = useMemo(() => {
    const counts: Record<string, number> = { All: data.leads.length };
    for (const s of SOURCES) counts[s] = 0;
    for (const l of data.leads) {
      counts[l.source] = (counts[l.source] || 0) + 1;
    }
    return counts;
  }, [data.leads]);

  const isReadOnlyMonitor =
    activeRole === 'owner' ||
    activeRole === 'admin' ||
    actualRole === 'owner' ||
    actualRole === 'admin';
  const canModifyPipeline =
    !isReadOnlyMonitor &&
    (activeRole === 'superadmin' ||
      activeRole === 'marketing_coordinator' ||
      activeRole === 'sales_manager');
  const canLogSample =
    !isReadOnlyMonitor &&
    (activeRole === 'superadmin' ||
      activeRole === 'marketing_coordinator' ||
      activeRole === 'sales_manager' ||
      activeRole === 'sales_rep');
  const isReadOnlyOwner = isReadOnlyMonitor;

  const leadSamples = data.leadSamples || [];
  const filteredSamples = useMemo(() => {
    const base =
      sampleDateFilter === 'today'
        ? leadSamples.filter((s) => s.sampleDate === data.dateIST)
        : leadSamples;
    if (activeRole === 'sales_rep') {
      return base.filter((s) => s.loggedBy === data.currentUser.id);
    }
    return base;
  }, [leadSamples, sampleDateFilter, data.dateIST, activeRole, data.currentUser.id]);

  const dailyRepSampleSummary = useMemo(() => {
    const todayDrops = leadSamples.filter((s) => s.sampleDate === data.dateIST);
    const map = new Map<string, { repName: string; drops: number; totalUnits: number }>();
    for (const s of todayDrops) {
      const key = s.loggedBy || s.loggedByName || 'team';
      const entry = map.get(key) || {
        repName: s.loggedByName || 'Team Member',
        drops: 0,
        totalUnits: 0,
      };
      entry.drops += 1;
      entry.totalUnits += Number(s.sampleQty || 1);
      map.set(key, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.totalUnits - a.totalUnits);
  }, [leadSamples, data.dateIST]);

  const selectedSampleProduct =
    data.products.find((p) => p.id === sampleForm.productId) || data.products[0];

  const openSampleModal = (lead: Lead) => {
    const prod = data.products[0];
    setSampleLead(lead);
    setSampleForm({
      productId: prod?.id || 1,
      fragrance: prod?.fragrances?.[0] || 'Standard',
      sampleQty: 1,
      unitLabel: 'Sample Pack',
      sampleDate: data.dateIST,
      notes: '',
    });
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setImportFileName(file.name);
    try {
      let parsed: ParsedImportRow[] = [];
      if (file.name.toLowerCase().endsWith('.csv')) {
        const text = await file.text();
        parsed = mapSpreadsheetRows(parseCSVText(text));
      } else {
        const { readSheet } = await import('read-excel-file/browser');
        const sheetRows = await readSheet(file);
        parsed = mapSpreadsheetRows(sheetRows as unknown[][]);
      }
      setImportRows(parsed);
      if (parsed.length === 0) {
        setErrorMsg(
          'No valid rows detected. Include a header row (business_name, contact_person, phone, city_zone, lead_type, source, notes).'
        );
      }
    } catch (err: any) {
      setImportRows([]);
      setErrorMsg(err?.message || 'Could not parse uploaded spreadsheet.');
    }
  };

  const handleConfirmBulkImport = async () => {
    if (importRows.length === 0 || importingBusy) return;
    setImportingBusy(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await onBulkImportLeads({
        rows: importRows,
        optInSource: importOptIn,
        defaultSource: importDefaultSource,
      });
      setNotice(
        `Imported ${res.inserted} new lead${res.inserted === 1 ? '' : 's'}, skipped ${res.skippedDuplicates} duplicate${res.skippedDuplicates === 1 ? '' : 's'}${res.skippedInvalid > 0 ? ` (${res.skippedInvalid} invalid phone/name)` : ''}.`
      );
      setShowImportModal(false);
      setImportRows([]);
      setImportFileName('');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not import leads.');
    } finally {
      setImportingBusy(false);
    }
  };

  const handleDownloadSampleCsv = () => {
    const csv = [
      'business_name,contact_person,phone,city_zone,lead_type,source,notes',
      'Example Wholesale Mart,Ramesh Sharma,9876543210,Jalna,wholesaler,IndiaMART,Interested in 115g Zipper',
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bliss-leads-import-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSubmitSampleDrop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sampleLead || savingSample) return;
    setSavingSample(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await onLogLeadSample(sampleLead.id, {
        productId: sampleForm.productId,
        fragrance: sampleForm.fragrance,
        sampleQty: sampleForm.sampleQty,
        unitLabel: sampleForm.unitLabel,
        sampleDate: sampleForm.sampleDate || data.dateIST,
        notes: sampleForm.notes,
      });
      setNotice(
        `Logged sample drop for "${sampleLead.businessName}" (No inventory deducted). Stage set to Sample Sent · Next follow-up: ${res?.followupDate || '+3 days'}.`
      );
      setSampleLead(null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not log sample drop.');
    } finally {
      setSavingSample(false);
    }
  };

  const handleAddLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadForm.businessName.trim() || !leadForm.phone.trim() || addingLead) return;
    const resolvedLeadType =
      leadForm.leadType === 'other'
        ? leadForm.customLeadType.trim()
        : leadForm.leadType;
    if (!resolvedLeadType) {
      setErrorMsg('Please specify the lead type when "Other" is selected.');
      return;
    }
    setAddingLead(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      await onCreateLead({
        businessName: leadForm.businessName,
        contactPerson: leadForm.contactPerson,
        phone: leadForm.phone,
        cityZone: leadForm.cityZone,
        leadType: resolvedLeadType,
        source: leadForm.source,
        nextFollowupDate: leadForm.nextFollowupDate,
        competitorNotes: leadForm.competitorNotes,
      });
      const savedSource = leadForm.source;
      setLeadForm({
        businessName: '',
        contactPerson: '',
        phone: '',
        cityZone: '',
        leadType: 'wholesaler',
        customLeadType: '',
        source: savedSource,
        nextFollowupDate: data.dateIST,
        competitorNotes: '',
      });
      setNotice(`Manual ${savedSource} lead saved to the B2B pipeline.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not save lead.');
    } finally {
      setAddingLead(false);
    }
  };

  const handleStageChange = async (
    lead: Lead,
    nextStage: LeadStage,
    extra?: { nextFollowupDate?: string | null; competitorNotes?: string | null }
  ) => {
    setBusyId(lead.id);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await onUpdateLeadStage(lead.id, {
        stage: nextStage,
        ...(extra || {}),
      });
      if (nextStage === 'Converted' && res?.createdAccount) {
        setNotice(
          `Lead converted! Account "${res.createdAccount.businessName}" was automatically created for Field Sales order booking.`
        );
      } else if (nextStage === 'Converted' && res?.linkedExistingAccount) {
        setNotice(
          `Lead converted! Matched existing account "${res.linkedExistingAccount.businessName}" (no duplicate created).`
        );
      } else {
        setNotice(`Updated "${lead.businessName}" (${nextStage}).`);
      }
      setEditingLead(null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not update lead.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAddSurvey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!surveyForm.competitorBrand.trim() || !surveyForm.price || addingSurvey) return;
    setAddingSurvey(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      await onCreateSurvey({
        ...surveyForm,
        price: Number(surveyForm.price),
      });
      setSurveyForm({
        zone: '',
        competitorBrand: '',
        packSize: '100 Gm Zipper',
        price: '',
        scheme: '',
        notes: '',
      });
      setNotice('Competitor pricing & scheme sighting logged.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not save competitor survey.');
    } finally {
      setAddingSurvey(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation & Source Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap p-1 bg-zinc-200/70 rounded-xl gap-1">
          <button
            type="button"
            onClick={() => setSubTab('pipeline')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
              subTab === 'pipeline'
                ? 'bg-white text-zinc-900 shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            B2B Leads Pipeline ({data.leads.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('samples')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
              subTab === 'samples'
                ? 'bg-white text-zinc-900 shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            Daily Samples ({leadSamples.filter((s) => s.sampleDate === data.dateIST).length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('surveys')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
              subTab === 'surveys'
                ? 'bg-white text-zinc-900 shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            Competitor Survey Log ({data.competitorSurveys.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {subTab === 'pipeline' && canModifyPipeline && (
            <button
              type="button"
              onClick={() => {
                setImportRows([]);
                setImportFileName('');
                setShowImportModal(true);
              }}
              className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Import Excel / CSV
            </button>
          )}

          {subTab === 'pipeline' && (
            <div className="inline-flex p-1 bg-zinc-200/70 rounded-xl">
              <button
                type="button"
                onClick={() => setLeadViewMode('list')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  leadViewMode === 'list'
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                Lead List &amp; Flow
              </button>
              <button
                type="button"
                onClick={() => setLeadViewMode('kanban')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  leadViewMode === 'kanban'
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <Columns3 className="w-3.5 h-3.5" />
                Kanban Board
              </button>
            </div>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
          {errorMsg}
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900">
          {notice}
        </div>
      )}

      {subTab === 'pipeline' ? (
        <div className="space-y-6">
          {/* Manual Add Lead Form (IndiaMART, Meta Ad, WhatsApp, Website, Field Survey) */}
          {!isReadOnlyOwner && (
            <form
              onSubmit={handleAddLead}
              className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-semibold text-zinc-900">
                    Add Manual Lead (IndiaMART / B2B Inquiry)
                  </h3>
                  <p className="text-xs text-zinc-500">
                    Log manual leads from IndiaMART, Meta Ads, WhatsApp, or Field Surveys. Converting auto-creates the outlet account.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setLeadForm((prev) => ({
                      ...prev,
                      source: 'IndiaMART',
                      leadType: 'distributor',
                    }))
                  }
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                    leadForm.source === 'IndiaMART'
                      ? 'bg-amber-50 border-amber-300 text-amber-900'
                      : 'bg-zinc-50 border-zinc-200 text-zinc-700 hover:bg-zinc-100'
                  }`}
                >
                  IndiaMART Preset
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <input
                  required
                  value={leadForm.businessName}
                  onChange={(e) => setLeadForm({ ...leadForm, businessName: e.target.value })}
                  placeholder="Agency / Shop Name *"
                  className="min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm"
                />
                <input
                  value={leadForm.contactPerson}
                  onChange={(e) => setLeadForm({ ...leadForm, contactPerson: e.target.value })}
                  placeholder="Contact Person Name"
                  className="min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm"
                />
                <input
                  required
                  value={leadForm.phone}
                  onChange={(e) => setLeadForm({ ...leadForm, phone: e.target.value })}
                  placeholder="WhatsApp / Mobile *"
                  className="min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm font-mono-num"
                />
                <input
                  required
                  value={leadForm.cityZone}
                  onChange={(e) => setLeadForm({ ...leadForm, cityZone: e.target.value })}
                  placeholder="City / Zone *"
                  className="min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm"
                />
                <select
                  value={leadForm.leadType}
                  onChange={(e) =>
                    setLeadForm({ ...leadForm, leadType: e.target.value, customLeadType: '' })
                  }
                  className="min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm bg-white"
                >
                  <option value="distributor">Distributor</option>
                  <option value="wholesaler">Wholesaler</option>
                  <option value="retailer">Retailer</option>
                  <option value="other">Other (Specify)</option>
                </select>
                {leadForm.leadType === 'other' && (
                  <input
                    required
                    value={leadForm.customLeadType}
                    onChange={(e) =>
                      setLeadForm({ ...leadForm, customLeadType: e.target.value })
                    }
                    placeholder="Specify lead type (e.g. Temple / Institutional) *"
                    className="min-h-[42px] border border-amber-300 bg-amber-50/40 rounded-xl px-3 text-sm"
                  />
                )}
                <select
                  value={leadForm.source}
                  onChange={(e) => setLeadForm({ ...leadForm, source: e.target.value })}
                  className="min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm bg-white"
                >
                  {SOURCES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <div>
                  <input
                    type="date"
                    value={leadForm.nextFollowupDate}
                    onChange={(e) =>
                      setLeadForm({ ...leadForm, nextFollowupDate: e.target.value })
                    }
                    title="Next Follow-up Date"
                    aria-label="Next Follow-up Date"
                    className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm font-mono-num bg-white"
                  />
                </div>
                <input
                  value={leadForm.competitorNotes}
                  onChange={(e) => setLeadForm({ ...leadForm, competitorNotes: e.target.value })}
                  placeholder="IndiaMART inquiry / SKU interest / notes"
                  className="min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={addingLead}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  {addingLead ? 'Saving Lead...' : `Add ${leadForm.source} Lead`}
                </button>
              </div>
            </form>
          )}

          {/* Filter Toolbar (Search, Source, Stage / Follow-Up Due) */}
          <div className="bg-white border border-zinc-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search agency, phone, city/zone, or inquiry notes..."
                  className="w-full min-h-[38px] pl-9 pr-3 border border-zinc-200 rounded-xl text-xs bg-zinc-50 focus:bg-white focus:outline-none focus:border-amber-700"
                />
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto">
                {['All', ...SOURCES].map((src) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setSourceFilter(src)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                      sourceFilter === src
                        ? 'bg-zinc-900 text-white'
                        : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                    }`}
                  >
                    {src} ({sourceCounts[src] ?? 0})
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pt-1 border-t border-zinc-100">
              {['All', 'Follow-up Due', ...STAGES].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStageFilter(st)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                    stageFilter === st
                      ? 'bg-amber-800 text-white'
                      : 'bg-zinc-50 border border-zinc-200 text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {leadViewMode === 'list' ? (
            <div className="bg-white border border-zinc-200 rounded-2xl p-5 overflow-x-auto">
              {filteredLeads.length === 0 ? (
                <p className="py-10 text-center text-xs text-zinc-500">
                  No B2B leads match the selected filters.
                </p>
              ) : (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 text-zinc-500">
                      <th className="py-2.5 pr-4 font-medium">Business / Contact</th>
                      <th className="py-2.5 pr-4 font-medium">Source &amp; Tier</th>
                      <th className="py-2.5 pr-4 font-medium">Follow-Up</th>
                      <th className="py-2.5 pr-4 font-medium">Inquiry / Notes</th>
                      <th className="py-2.5 pr-4 font-medium">Pipeline Stage</th>
                      {(canModifyPipeline || canLogSample) && (
                        <th className="py-2.5 font-medium text-right">Actions</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {filteredLeads.map((lead) => {
                      const stageIdx = STAGES.indexOf(lead.stage);
                      const nextStage = stageIdx >= 0 && stageIdx < 4 ? STAGES[stageIdx + 1] : null;
                      const isOverdue =
                        Boolean(lead.nextFollowupDate) &&
                        lead.nextFollowupDate! <= data.dateIST &&
                        lead.stage !== 'Converted' &&
                        lead.stage !== 'Lost';

                      return (
                        <tr key={lead.id} className="hover:bg-zinc-50/70 align-top">
                          <td className="py-3 pr-4">
                            <p className="font-semibold text-zinc-900">{lead.businessName}</p>
                            <p className="text-zinc-500">
                              {lead.contactPerson ? `${lead.contactPerson} · ` : ''}
                              {lead.cityZone}
                            </p>
                            <a
                              href={`tel:${lead.phone}`}
                              className="inline-flex items-center gap-1 font-mono-num text-amber-800 hover:underline mt-0.5"
                            >
                              <Phone className="w-3 h-3" />
                              {lead.phone}
                            </a>
                          </td>
                          <td className="py-3 pr-4">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-md font-semibold ${
                                lead.source === 'IndiaMART'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-zinc-100 text-zinc-700'
                              }`}
                            >
                              {lead.source}
                            </span>
                            <p className="text-zinc-500 capitalize mt-1">{lead.leadType}</p>
                            {lead.optInSource && (
                              <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-zinc-100 text-[10px] text-zinc-600">
                                {lead.optInSource.replace(/_/g, ' ')}
                              </span>
                            )}
                          </td>
                          <td className="py-3 pr-4 font-mono-num whitespace-nowrap">
                            {lead.nextFollowupDate ? (
                              <span
                                className={`inline-flex items-center gap-1 ${
                                  isOverdue ? 'text-red-700 font-semibold' : 'text-zinc-700'
                                }`}
                              >
                                <Calendar className="w-3 h-3" />
                                {lead.nextFollowupDate}
                                {isOverdue ? ' (Due)' : ''}
                              </span>
                            ) : (
                              <span className="text-zinc-400">—</span>
                            )}
                          </td>
                          <td className="py-3 pr-4 max-w-[240px] text-zinc-600">
                            {lead.competitorNotes || '—'}
                          </td>
                          <td className="py-3 pr-4">
                            {canModifyPipeline && lead.stage !== 'Converted' ? (
                              <select
                                disabled={busyId === lead.id}
                                value={lead.stage}
                                onChange={(e) =>
                                  handleStageChange(lead, e.target.value as LeadStage)
                                }
                                className="border border-zinc-200 rounded-lg px-2 py-1 bg-white text-xs font-medium text-zinc-800"
                              >
                                {STAGES.map((st) => (
                                  <option key={st} value={st}>
                                    {st}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span
                                className={`font-semibold ${
                                  lead.stage === 'Converted'
                                    ? 'text-emerald-700'
                                    : lead.stage === 'Lost'
                                    ? 'text-zinc-400'
                                    : 'text-zinc-800'
                                }`}
                              >
                                {lead.stage}
                              </span>
                            )}
                          </td>
                          {(canModifyPipeline || canLogSample) && (
                            <td className="py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {canLogSample && (
                                  <button
                                    type="button"
                                    onClick={() => openSampleModal(lead)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold cursor-pointer"
                                  >
                                    <PackageCheck className="w-3 h-3" />
                                    Log Sample
                                  </button>
                                )}
                                {canModifyPipeline && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditingLead({
                                          id: lead.id,
                                          stage: lead.stage,
                                          nextFollowupDate: lead.nextFollowupDate || data.dateIST,
                                          competitorNotes: lead.competitorNotes || '',
                                        })
                                      }
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 cursor-pointer"
                                    >
                                      <Edit3 className="w-3 h-3" />
                                      Edit
                                    </button>
                                    {lead.stage !== 'Converted' && nextStage && (
                                      <button
                                        type="button"
                                        disabled={busyId === lead.id}
                                        onClick={() => handleStageChange(lead, nextStage)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-800 hover:bg-amber-900 text-white font-semibold cursor-pointer"
                                      >
                                        <span>{nextStage}</span>
                                        <ArrowRight className="w-3 h-3" />
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          ) : (
            /* 6-Stage Kanban Pipeline Board */
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {STAGES.map((stage) => {
                const stageLeads = filteredLeads.filter((l) => l.stage === stage);
                return (
                  <div
                    key={stage}
                    className="bg-white border border-zinc-200 rounded-2xl p-4 flex flex-col gap-3"
                  >
                    <div className="flex items-center justify-between pb-2.5 border-b border-zinc-100">
                      <h4 className="text-sm font-semibold text-zinc-900">{stage}</h4>
                      <span className="font-mono-num text-xs font-semibold text-zinc-500">
                        {stageLeads.length}
                      </span>
                    </div>

                    {stageLeads.length === 0 ? (
                      <p className="py-6 text-center text-xs text-zinc-400">
                        No leads in {stage}
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {stageLeads.map((lead) => {
                          const stageIdx = STAGES.indexOf(lead.stage);
                          const nextStage =
                            stageIdx >= 0 && stageIdx < 4 ? STAGES[stageIdx + 1] : null;
                          return (
                            <div
                              key={lead.id}
                              className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200/80 space-y-2"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-zinc-900 truncate">
                                    {lead.businessName}
                                  </p>
                                  <p className="text-xs text-zinc-500 capitalize">
                                    {lead.leadType} · {lead.cityZone} · {lead.source}
                                  </p>
                                </div>
                                {canModifyPipeline && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingLead({
                                        id: lead.id,
                                        stage: lead.stage,
                                        nextFollowupDate: lead.nextFollowupDate || data.dateIST,
                                        competitorNotes: lead.competitorNotes || '',
                                      })
                                    }
                                    className="p-1 text-zinc-400 hover:text-zinc-800 cursor-pointer"
                                    aria-label="Edit follow-up and notes"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>

                              {lead.contactPerson && (
                                <p className="text-xs text-zinc-600">Contact: {lead.contactPerson}</p>
                              )}

                              <div className="flex items-center justify-between text-xs">
                                <a
                                  href={`tel:${lead.phone}`}
                                  className="inline-flex items-center gap-1 font-mono-num text-amber-800 hover:underline"
                                >
                                  <Phone className="w-3 h-3" />
                                  {lead.phone}
                                </a>
                                {lead.nextFollowupDate && (
                                  <span className="font-mono-num text-zinc-500">
                                    Follow-up {lead.nextFollowupDate}
                                  </span>
                                )}
                              </div>

                              {lead.competitorNotes && (
                                <p className="text-xs text-zinc-600 leading-relaxed pt-1 border-t border-zinc-200/60">
                                  {lead.competitorNotes}
                                </p>
                              )}

                              {(canModifyPipeline || canLogSample) && lead.stage !== 'Converted' && (
                                <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
                                  {canLogSample && (
                                    <button
                                      type="button"
                                      onClick={() => openSampleModal(lead)}
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-semibold cursor-pointer"
                                    >
                                      <PackageCheck className="w-3 h-3" />
                                      Log Sample
                                    </button>
                                  )}
                                  {canModifyPipeline && (
                                    <select
                                      disabled={busyId === lead.id}
                                      value={lead.stage}
                                      onChange={(e) =>
                                        handleStageChange(lead, e.target.value as LeadStage)
                                      }
                                      className="text-xs border border-zinc-200 rounded-lg px-2 py-1.5 bg-white text-zinc-700"
                                    >
                                      {STAGES.map((st) => (
                                        <option key={st} value={st}>
                                          Move to {st}
                                        </option>
                                      ))}
                                    </select>
                                  )}
                                  {canModifyPipeline && nextStage && (
                                    <button
                                      type="button"
                                      disabled={busyId === lead.id}
                                      onClick={() => handleStageChange(lead, nextStage)}
                                      className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 hover:text-amber-950 cursor-pointer whitespace-nowrap"
                                    >
                                      <span>{nextStage}</span>
                                      <ArrowRight className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Inline Edit Follow-Up & Notes Modal */}
          {editingLead && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
              <div className="w-full max-w-md bg-white rounded-2xl border border-zinc-200 p-6 space-y-4 shadow-xl">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-base font-bold text-zinc-900">
                    Update Lead Follow-Up &amp; Stage
                  </h3>
                  <button
                    type="button"
                    onClick={() => setEditingLead(null)}
                    className="p-1.5 text-zinc-500 hover:bg-zinc-100 rounded-lg cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="space-y-3 text-xs">
                  <div>
                    <label className="block text-zinc-500 mb-1">Stage</label>
                    <select
                      value={editingLead.stage}
                      onChange={(e) =>
                        setEditingLead({ ...editingLead, stage: e.target.value as LeadStage })
                      }
                      className="w-full min-h-[40px] border border-zinc-200 rounded-xl px-3 bg-white text-sm"
                    >
                      {STAGES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-zinc-500 mb-1">Next Follow-Up Date</label>
                    <input
                      type="date"
                      value={editingLead.nextFollowupDate}
                      onChange={(e) =>
                        setEditingLead({ ...editingLead, nextFollowupDate: e.target.value })
                      }
                      className="w-full min-h-[40px] border border-zinc-200 rounded-xl px-3 text-sm font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-500 mb-1">Inquiry / Call Notes</label>
                    <textarea
                      rows={3}
                      value={editingLead.competitorNotes}
                      onChange={(e) =>
                        setEditingLead({ ...editingLead, competitorNotes: e.target.value })
                      }
                      placeholder="Sample details, quote shared, or call feedback"
                      className="w-full border border-zinc-200 rounded-xl p-3 text-sm"
                    />
                  </div>
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setEditingLead(null)}
                    className="flex-1 min-h-[42px] rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busyId === editingLead.id}
                    onClick={() => {
                      const target = data.leads.find((l) => l.id === editingLead.id);
                      if (!target) return;
                      handleStageChange(target, editingLead.stage, {
                        nextFollowupDate: editingLead.nextFollowupDate || null,
                        competitorNotes: editingLead.competitorNotes,
                      });
                    }}
                    className="flex-1 min-h-[42px] rounded-xl bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                  >
                    {busyId === editingLead.id ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : subTab === 'samples' ? (
        <div className="space-y-6">
          {/* Daily Per-Rep Samples Provided Summary */}
          <div className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-zinc-900">
                  Daily Samples Provided by Team ({data.dateIST})
                </h3>
                <p className="text-xs text-zinc-500">
                  Tracks samples given during B2B lead visits without disturbing Finished Goods warehouse stock.
                </p>
              </div>
              <div className="inline-flex p-1 bg-zinc-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => setSampleDateFilter('today')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    sampleDateFilter === 'today' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600'
                  }`}
                >
                  Today ({data.dateIST})
                </button>
                <button
                  type="button"
                  onClick={() => setSampleDateFilter('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    sampleDateFilter === 'all' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600'
                  }`}
                >
                  All History ({leadSamples.length})
                </button>
              </div>
            </div>

            {dailyRepSampleSummary.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {dailyRepSampleSummary.map((rep) => (
                  <div
                    key={rep.repName}
                    className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3 flex items-center justify-between"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-zinc-900 truncate">{rep.repName}</p>
                      <p className="text-[11px] text-zinc-500">{rep.drops} shop drop{rep.drops === 1 ? '' : 's'} today</p>
                    </div>
                    <span className="font-mono-num text-base font-bold text-emerald-800 shrink-0">
                      {rep.totalUnits} packs
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-zinc-500 py-2">
                No lead sample drops logged yet for {data.dateIST}. Use &ldquo;Log Sample&rdquo; on any lead row in B2B Leads Pipeline.
              </p>
            )}
          </div>

          <div className="bg-white border border-zinc-200 rounded-2xl p-5 overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 text-zinc-500">
                  <th className="py-2.5 pr-4 font-medium">Date (IST)</th>
                  <th className="py-2.5 pr-4 font-medium">Provided By</th>
                  <th className="py-2.5 pr-4 font-medium">Lead / Party</th>
                  <th className="py-2.5 pr-4 font-medium">SKU &amp; Fragrance</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Quantity</th>
                  <th className="py-2.5 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {filteredSamples.map((s) => (
                  <tr key={s.id} className="hover:bg-zinc-50/70">
                    <td className="py-2.5 pr-4 font-mono-num text-zinc-600">{s.sampleDate}</td>
                    <td className="py-2.5 pr-4 font-semibold text-zinc-900">{s.loggedByName}</td>
                    <td className="py-2.5 pr-4">
                      <p className="font-medium text-zinc-800">{s.leadName}</p>
                      {s.leadZone && <p className="text-[11px] text-zinc-400">{s.leadZone}</p>}
                    </td>
                    <td className="py-2.5 pr-4">
                      <p className="font-medium text-zinc-800">{s.productName}</p>
                      <p className="text-[11px] text-zinc-500">{s.fragrance}</p>
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono-num font-semibold text-emerald-800">
                      {s.sampleQty} {s.unitLabel}
                    </td>
                    <td className="py-2.5 text-zinc-600">{s.notes || '—'}</td>
                  </tr>
                ))}
                {filteredSamples.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-zinc-500">
                      No sample drops match the selected filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Competitor Survey Form */}
          {!isReadOnlyOwner && (
            <form
              onSubmit={handleAddSurvey}
              className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-4"
            >
              <h3 className="font-display text-base font-semibold text-zinc-900">
                Log Competitor Brand &amp; Scheme Survey
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <input
                  required
                  value={surveyForm.zone}
                  onChange={(e) => setSurveyForm({ ...surveyForm, zone: e.target.value })}
                  placeholder="Market Zone *"
                  className="min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm"
                />
                <input
                  required
                  value={surveyForm.competitorBrand}
                  onChange={(e) =>
                    setSurveyForm({ ...surveyForm, competitorBrand: e.target.value })
                  }
                  placeholder="Competitor Brand *"
                  className="min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm"
                />
                <input
                  required
                  value={surveyForm.packSize}
                  onChange={(e) => setSurveyForm({ ...surveyForm, packSize: e.target.value })}
                  placeholder="Pack Size (e.g. 100g Zipper) *"
                  className="min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm"
                />
                <input
                  required
                  type="number"
                  step="0.5"
                  min={0}
                  value={surveyForm.price}
                  onChange={(e) => setSurveyForm({ ...surveyForm, price: e.target.value })}
                  placeholder="Retail / MRP Price (₹) *"
                  className="min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm font-mono-num"
                />
                <input
                  value={surveyForm.scheme}
                  onChange={(e) => setSurveyForm({ ...surveyForm, scheme: e.target.value })}
                  placeholder="Scheme (e.g. 24+2 Free)"
                  className="min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm"
                />
              </div>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  value={surveyForm.notes}
                  onChange={(e) => setSurveyForm({ ...surveyForm, notes: e.target.value })}
                  placeholder="Shelf visibility, retailer margin comparison, or distributor feedback"
                  className="flex-1 min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm"
                />
                <button
                  type="submit"
                  disabled={addingSurvey}
                  className="min-h-[42px] px-5 rounded-xl bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  {addingSurvey ? 'Logging...' : 'Save Survey Entry'}
                </button>
              </div>
            </form>
          )}

          {/* Competitor Surveys Table */}
          <div className="bg-white border border-zinc-200 rounded-2xl p-5 overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 text-zinc-500">
                  <th className="py-2.5 pr-4 font-medium">Zone</th>
                  <th className="py-2.5 pr-4 font-medium">Competitor Brand</th>
                  <th className="py-2.5 pr-4 font-medium">Pack Size</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Price (₹)</th>
                  <th className="py-2.5 pr-4 font-medium">Scheme Offered</th>
                  <th className="py-2.5 font-medium">Field Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {data.competitorSurveys.map((s) => (
                  <tr key={s.id} className="hover:bg-zinc-50/80">
                    <td className="py-3 pr-4 font-medium text-zinc-700">{s.zone}</td>
                    <td className="py-3 pr-4 font-semibold text-zinc-900">{s.competitorBrand}</td>
                    <td className="py-3 pr-4 text-zinc-600">{s.packSize}</td>
                    <td className="py-3 pr-4 text-right font-mono-num font-semibold text-zinc-900">
                      {formatINR(s.price)}
                    </td>
                    <td className="py-3 pr-4 text-amber-900 font-medium">{s.scheme || '—'}</td>
                    <td className="py-3 text-zinc-600">{s.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Bulk Import Leads (Excel / CSV) */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-zinc-200 p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-emerald-700" />
                <h3 className="font-display text-base font-bold text-zinc-900">
                  Import Leads from Excel (.xlsx) or CSV
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="p-1.5 text-zinc-500 hover:bg-zinc-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-zinc-50 border border-zinc-200 p-3.5 text-xs text-zinc-600 space-y-2">
              <p>
                Columns recognized: <code>business_name</code>, <code>contact_person</code>,{' '}
                <code>phone</code> (Indian numbers normalized to 10 digits, duplicates skipped),{' '}
                <code>city_zone</code>, <code>lead_type</code>, <code>source</code>,{' '}
                <code>notes</code>.
              </p>
              <button
                type="button"
                onClick={handleDownloadSampleCsv}
                className="inline-flex items-center gap-1.5 text-amber-800 font-semibold hover:underline cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download Sample CSV Template
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-zinc-500 mb-1 font-medium">Opt-In Source Tag</label>
                <select
                  value={importOptIn}
                  onChange={(e) => setImportOptIn(e.target.value)}
                  className="w-full min-h-[38px] border border-zinc-200 rounded-xl px-3 bg-white"
                >
                  <option value="Cold_Scrape">Cold_Scrape</option>
                  <option value="Inbound_OptIn">Inbound_OptIn</option>
                  <option value="Field_Consent">Field_Consent</option>
                </select>
              </div>
              <div>
                <label className="block text-zinc-500 mb-1 font-medium">Default Lead Source</label>
                <select
                  value={importDefaultSource}
                  onChange={(e) => setImportDefaultSource(e.target.value)}
                  className="w-full min-h-[38px] border border-zinc-200 rounded-xl px-3 bg-white"
                >
                  {SOURCES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-zinc-500 mb-1 font-medium">
                Select .xlsx or .csv file
              </label>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleImportFileChange}
                className="block w-full text-xs text-zinc-700 file:mr-3 file:py-2 file:px-3.5 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-amber-50 file:text-amber-900 hover:file:bg-amber-100 border border-zinc-200 rounded-xl p-1.5"
              />
            </div>

            {importFileName && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-950">
                <strong>{importFileName}</strong>: Parsed{' '}
                <span className="font-mono-num font-bold">{importRows.length}</span> row
                {importRows.length === 1 ? '' : 's'} ready for deduplication &amp; import.
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="flex-1 min-h-[40px] rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={importRows.length === 0 || importingBusy}
                onClick={handleConfirmBulkImport}
                className="flex-1 min-h-[40px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {importingBusy ? 'Importing...' : `Import ${importRows.length || 0} Leads`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Log Non-Inventory Sample Drop */}
      {sampleLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSubmitSampleDrop}
            className="w-full max-w-md bg-white rounded-2xl border border-zinc-200 p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-zinc-900">
                  Log Sample Drop
                </h3>
                <p className="text-xs text-zinc-500">
                  {sampleLead.businessName} · {sampleLead.cityZone}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSampleLead(null)}
                className="p-1.5 text-zinc-500 hover:bg-zinc-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] text-emerald-900">
              Records daily team sampling, sets stage to <strong>Sample Sent</strong>, and sets next
              follow-up +3 days IST. Does <strong>not</strong> modify warehouse inventory.
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-zinc-500 mb-1">Bliss SKU *</label>
                <select
                  value={sampleForm.productId}
                  onChange={(e) => {
                    const pid = Number(e.target.value);
                    const prod = data.products.find((p) => p.id === pid);
                    setSampleForm({
                      ...sampleForm,
                      productId: pid,
                      fragrance: prod?.fragrances?.[0] || 'Standard',
                    });
                  }}
                  className="w-full min-h-[40px] border border-zinc-200 rounded-xl px-3 bg-white text-sm"
                >
                  {data.products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.productName} ({p.weightLabel})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-zinc-500 mb-1">Fragrance *</label>
                <select
                  value={sampleForm.fragrance}
                  onChange={(e) => setSampleForm({ ...sampleForm, fragrance: e.target.value })}
                  className="w-full min-h-[40px] border border-zinc-200 rounded-xl px-3 bg-white text-sm"
                >
                  {(selectedSampleProduct?.fragrances?.length
                    ? selectedSampleProduct.fragrances
                    : ['Standard']
                  ).map((fr) => (
                    <option key={fr} value={fr}>
                      {fr}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-zinc-500 mb-1">Qty *</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={sampleForm.sampleQty}
                    onChange={(e) =>
                      setSampleForm({
                        ...sampleForm,
                        sampleQty: Math.max(1, Number(e.target.value)),
                      })
                    }
                    className="w-full min-h-[40px] border border-zinc-200 rounded-xl px-3 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-zinc-500 mb-1">Unit</label>
                  <select
                    value={sampleForm.unitLabel}
                    onChange={(e) => setSampleForm({ ...sampleForm, unitLabel: e.target.value })}
                    className="w-full min-h-[40px] border border-zinc-200 rounded-xl px-2 bg-white text-xs"
                  >
                    <option value="Sample Pack">Sample Pack</option>
                    <option value="Pouch">Pouch</option>
                    <option value="Box">Box</option>
                    <option value="Display Card">Display Card</option>
                  </select>
                </div>
                <div>
                  <label className="block text-zinc-500 mb-1">Date (IST)</label>
                  <input
                    type="date"
                    value={sampleForm.sampleDate}
                    onChange={(e) => setSampleForm({ ...sampleForm, sampleDate: e.target.value })}
                    className="w-full min-h-[40px] border border-zinc-200 rounded-xl px-2 text-xs font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label className="block text-zinc-500 mb-1">Notes</label>
                <input
                  value={sampleForm.notes}
                  onChange={(e) => setSampleForm({ ...sampleForm, notes: e.target.value })}
                  placeholder="Shopkeeper feedback or trial details (optional)"
                  className="w-full min-h-[40px] border border-zinc-200 rounded-xl px-3 text-sm"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSampleLead(null)}
                className="flex-1 min-h-[40px] rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingSample}
                className="flex-1 min-h-[40px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {savingSample ? 'Saving...' : 'Confirm Sample Drop'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
