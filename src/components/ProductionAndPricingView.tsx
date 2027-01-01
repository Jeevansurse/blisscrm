import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  Edit3,
  Factory,
  FileSpreadsheet,
  Plus,
  Save,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type { Row, Sheet } from 'write-excel-file/browser';
import {
  Account,
  BootstrapPayload,
  CustomerTier,
  Product,
  SampleProduct,
  UserRole,
} from '../types';
import { formatINR } from '../utils/istDate';
import { compressAvatarToSquareJpeg } from '../utils/imageCompress';
import { isValidNumericDraft, NumInput } from './NumInput';
import { UserAvatar } from './UserAvatar';

interface ProductionAndPricingViewProps {
  data: BootstrapPayload;
  activeRole: UserRole;
  actualRole: UserRole;
  onLogBatch: (payload: any) => Promise<void>;
  onUpdateRawMaterial: (id: number, currentStock: number, minReorderLevel: number) => Promise<void>;
  onCreateProduct: (payload: any) => Promise<void>;
  onUpdateProduct: (productId: number, payload: any) => Promise<void>;
  onDeleteProduct?: (productId: number) => Promise<any>;
  onUpdatePrice: (
    id: number,
    priceWithScheme: number,
    priceWithoutScheme: number | null,
    notes: string
  ) => Promise<void>;
  onRecalculateMargins?: () => Promise<void>;
  onToggleSankrantiOffer?: (enabled: boolean) => Promise<void>;
  onCreateAccount?: (payload: any) => Promise<any>;
  onUpdateAccount: (accountId: string, payload: any) => Promise<void>;
  onDeleteAccount?: (accountId: string) => Promise<{ deleted?: boolean; archived?: boolean; message?: string }>;
  onSearchAccounts?: (q: string, tier: string) => Promise<Account[]>;
  onCreateUser: (payload: {
    fullName: string;
    phone: string;
    email?: string;
    password: string;
    role: UserRole;
    assignedZone: string;
  }) => Promise<void>;
  onUpdateUserRole: (
    userId: string,
    payload: {
      fullName?: string;
      phone?: string;
      email?: string;
      role: UserRole;
      assignedZone: string;
      newPassword?: string;
      isActive?: boolean;
    }
  ) => Promise<void>;
  onUploadUserAvatar?: (userId: string, avatarDataUrl: string) => Promise<void>;
  onRemoveUserAvatar?: (userId: string) => Promise<void>;
  onCreateSampleProduct: (payload: {
    productName: string;
    weightLabel: string;
    fragrances: string;
  }) => Promise<void>;
  onUpdateSampleProduct: (
    id: number,
    payload: {
      productName: string;
      weightLabel: string;
      fragrances: string;
      isActive: boolean;
    }
  ) => Promise<void>;
  onDeleteSampleProduct: (id: number) => Promise<void>;
}

export const ProductionAndPricingView: React.FC<ProductionAndPricingViewProps> = ({
  data,
  activeRole,
  actualRole,
  onLogBatch,
  onUpdateRawMaterial,
  onCreateProduct,
  onUpdateProduct,
  onDeleteProduct,
  onUpdatePrice,
  onRecalculateMargins,
  onToggleSankrantiOffer,
  onCreateAccount,
  onUpdateAccount,
  onDeleteAccount,
  onSearchAccounts,
  onCreateUser,
  onUpdateUserRole,
  onUploadUserAvatar,
  onRemoveUserAvatar,
  onCreateSampleProduct,
  onUpdateSampleProduct,
  onDeleteSampleProduct,
}) => {
  const [section, setSection] = useState<
    'batches' | 'materials' | 'pricing' | 'samples' | 'team' | 'shops'
  >('batches');
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [togglingSankranti, setTogglingSankranti] = useState(false);
  const sankrantiOfferEnabled = data.sankrantiOfferEnabled !== false;
  const canToggleSankranti =
    actualRole === 'superadmin' && activeRole === 'superadmin' && Boolean(onToggleSankrantiOffer);

  const activeProducts = useMemo(
    () => data.products.filter((p) => p.isActive),
    [data.products]
  );

  // Batch entry form
  const [batchForm, setBatchForm] = useState({
    batchDate: data.dateIST,
    productId: activeProducts[0]?.id || data.products[0]?.id || 1,
    fragrance: activeProducts[0]?.fragrances?.[0] || data.products[0]?.fragrances?.[0] || 'Standard',
    outersProduced: 25,
    wastageQty: '0.5',
    wastageNotes: '',
    rawMaterialConsumed: '45 kg bamboo sticks, 6L perfume oil, 700 zipper pouches',
  });
  const [loggingBatch, setLoggingBatch] = useState(false);

  // Raw material draft edits
  const [rmDrafts, setRmDrafts] = useState<Record<number, { stock: string; min: string }>>({});
  const [savingRmId, setSavingRmId] = useState<number | null>(null);

  // Product Add / Edit
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [newProductForm, setNewProductForm] = useState({
    productName: '',
    category: 'Combo Packs',
    weightLabel: '',
    stickCount: '',
    fragrances: 'Mixed Assorted',
    mrp: '',
    schemeLabel: 'Standard Outer',
    minStockOuters: '20',
    retailerRate: '',
    wholesalerRate: '',
    distributorRate: '',
  });
  const [creatingProduct, setCreatingProduct] = useState(false);
  const [editingProduct, setEditingProduct] = useState<{
    id: number;
    productName: string;
    category: string;
    weightLabel: string;
    stickCount: string;
    fragrances: string;
    mrp: string;
    schemeLabel: string;
    minStockOuters: string;
    isActive: boolean;
  } | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);

  // Pricing draft edits
  const [priceDrafts, setPriceDrafts] = useState<
    Record<number, { rate: string; without: string; notes: string }>
  >({});
  const [savingPriceId, setSavingPriceId] = useState<number | null>(null);
  const [syncingMargins, setSyncingMargins] = useState(false);
  const [deletingProductId, setDeletingProductId] = useState<number | null>(null);
  const [showArchivedProducts, setShowArchivedProducts] = useState(false);

  // Team role edits & new user creation
  const [userDrafts, setUserDrafts] = useState<
    Record<
      string,
      {
        fullName: string;
        phone: string;
        email: string;
        role: UserRole;
        zone: string;
        newPassword: string;
        isActive: boolean;
      }
    >
  >({});
  const [savingUserId, setSavingUserId] = useState<string | null>(null);
  const [newUserForm, setNewUserForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    role: 'sales_rep' as UserRole,
    assignedZone: '',
    password: '',
  });
  const [creatingUser, setCreatingUser] = useState(false);
  const [teamError, setTeamError] = useState<string | null>(null);
  const [avatarBusyUserId, setAvatarBusyUserId] = useState<string | null>(null);

  // Shops Data Management
  const [shopSearch, setShopSearch] = useState('');
  const [shopTierFilter, setShopTierFilter] = useState<'all' | CustomerTier>('all');
  const [showArchivedShops, setShowArchivedShops] = useState(false);
  const [editingShop, setEditingShop] = useState<{
    id: string;
    businessName: string;
    contactPerson: string;
    phone: string;
    accountType: CustomerTier;
    zone: string;
    address: string;
    gstin: string;
    potentialTier: string;
    isActive: boolean;
  } | null>(null);
  const [savingShop, setSavingShop] = useState(false);
  const [showAddAdminShop, setShowAddAdminShop] = useState(false);
  const [newAdminShop, setNewAdminShop] = useState({
    businessName: '',
    contactPerson: '',
    phone: '',
    accountType: 'retailer' as CustomerTier,
    zone: '',
    address: '',
    gstin: '',
    potentialTier: 'High',
  });
  const [creatingAdminShop, setCreatingAdminShop] = useState(false);
  const [confirmDeleteShopId, setConfirmDeleteShopId] = useState<string | null>(null);
  const [deletingShopId, setDeletingShopId] = useState<string | null>(null);
  const [exportingShops, setExportingShops] = useState(false);
  const [remoteShops, setRemoteShops] = useState<Account[] | null>(null);

  useEffect(() => {
    if (section !== 'shops' || !onSearchAccounts) return;
    const q = shopSearch.trim();
    const needsRemote =
      q.length >= 2 ||
      (data.accountsTotalCount !== undefined && data.accountsTotalCount > data.accounts.length);
    if (!needsRemote) {
      setRemoteShops(null);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(() => {
      onSearchAccounts(q, shopTierFilter)
        .then((rows) => {
          if (!cancelled) setRemoteShops(rows);
        })
        .catch(() => {
          if (!cancelled) setRemoteShops(null);
        });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [section, shopSearch, shopTierFilter, data.accounts.length, data.accountsTotalCount, onSearchAccounts]);

  const selectedBatchProduct = data.products.find((p) => p.id === batchForm.productId);
  const isOwnerReadOnly = actualRole === 'owner' || actualRole === 'admin';
  const canLogProduction =
    !isOwnerReadOnly &&
    (activeRole === 'superadmin' ||
      activeRole === 'production' ||
      activeRole === 'marketing_coordinator');
  const canManageData =
    !isOwnerReadOnly &&
    (activeRole === 'superadmin' || activeRole === 'marketing_coordinator');
  const canManageTeam = canManageData;
  const isSuperAdmin = actualRole === 'superadmin' && activeRole === 'superadmin';

  // Super Admin Sample SKU Catalog state
  const sampleProducts = data.sampleProducts || [];
  const [newSampleSku, setNewSampleSku] = useState({
    productName: '',
    weightLabel: 'Single Piece',
    fragrances: 'Chandan, Rose, Mogra',
  });
  const [creatingSampleSku, setCreatingSampleSku] = useState(false);
  const [editingSampleSku, setEditingSampleSku] = useState<{
    id: number;
    productName: string;
    weightLabel: string;
    fragrances: string;
    isActive: boolean;
  } | null>(null);
  const [savingSampleSku, setSavingSampleSku] = useState(false);
  const [confirmDeleteSampleId, setConfirmDeleteSampleId] = useState<number | null>(null);
  const [deletingSampleId, setDeletingSampleId] = useState<number | null>(null);

  const startEditSampleSku = (sp: SampleProduct) => {
    setConfirmDeleteSampleId(null);
    setEditingSampleSku({
      id: sp.id,
      productName: sp.productName,
      weightLabel: sp.weightLabel,
      fragrances: (sp.fragrances || []).join(', '),
      isActive: sp.isActive,
    });
  };

  const roleLabels: Record<UserRole, string> = {
    superadmin: 'Super Admin',
    admin: 'Admin',
    owner: 'Owner (Chairman)',
    marketing_coordinator: 'Marketing Coordinator',
    marketing_manager: 'Marketing Manager',
    marketing_manager_2: 'Area / Field Marketing Manager',
    sales_manager: 'Sales Manager',
    sales_rep: 'Field Sales Representative',
    production: 'Factory Supervisor',
    dispatch: 'Dispatch Person',
    delivery: 'Delivery Person',
    accountant: 'Accountant (Billing)',
  };

  const filteredShops = useMemo(() => {
    const source = remoteShops !== null ? remoteShops : data.accounts;
    const q = shopSearch.trim().toLowerCase();
    return source.filter((a) => {
      if (!showArchivedShops && a.isActive === false) return false;
      if (shopTierFilter !== 'all' && a.accountType !== shopTierFilter) return false;
      if (q) {
        return (
          a.businessName.toLowerCase().includes(q) ||
          a.zone.toLowerCase().includes(q) ||
          a.phone.toLowerCase().includes(q) ||
          (a.gstin || '').toLowerCase().includes(q) ||
          (a.contactPerson || '').toLowerCase().includes(q) ||
          (a.address || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [remoteShops, data.accounts, shopSearch, shopTierFilter, showArchivedShops]);

  const handleLogBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loggingBatch) return;
    setLoggingBatch(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      await onLogBatch({
        ...batchForm,
        outersProduced: Number(batchForm.outersProduced),
        wastageQty: Number(batchForm.wastageQty) || 0,
      });
      setNotice(
        `Factory batch logged (+${batchForm.outersProduced} outers) and automatically credited to Finished Goods Inventory.`
      );
      setBatchForm((prev) => ({ ...prev, wastageNotes: '' }));
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not log production batch.');
    } finally {
      setLoggingBatch(false);
    }
  };

  const handleCreateProductSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProductForm.productName.trim() || !newProductForm.weightLabel.trim() || creatingProduct) {
      return;
    }
    setCreatingProduct(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      const mrp = Number(newProductForm.mrp);
      await onCreateProduct({
        productName: newProductForm.productName.trim(),
        category: newProductForm.category.trim() || 'Combo Packs',
        weightLabel: newProductForm.weightLabel.trim(),
        stickCount: newProductForm.stickCount.trim(),
        fragrances: newProductForm.fragrances
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        mrp,
        schemeLabel: newProductForm.schemeLabel.trim(),
        minStockOuters: Number(newProductForm.minStockOuters) || 20,
        retailerRate:
          newProductForm.retailerRate.trim() !== '' ? Number(newProductForm.retailerRate) : mrp,
        wholesalerRate:
          newProductForm.wholesalerRate.trim() !== '' ? Number(newProductForm.wholesalerRate) : mrp,
        distributorRate:
          newProductForm.distributorRate.trim() !== '' ? Number(newProductForm.distributorRate) : mrp,
      });
      setNotice(`Added new SKU "${newProductForm.productName.trim()}" to Product Catalog.`);
      setNewProductForm({
        productName: '',
        category: 'Combo Packs',
        weightLabel: '',
        stickCount: '',
        fragrances: 'Mixed Assorted',
        mrp: '',
        schemeLabel: 'Standard Outer',
        minStockOuters: '20',
        retailerRate: '',
        wholesalerRate: '',
        distributorRate: '',
      });
      setShowAddProduct(false);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not add product.');
    } finally {
      setCreatingProduct(false);
    }
  };

  const handleSaveEditedProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct || savingProduct) return;
    setSavingProduct(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      await onUpdateProduct(editingProduct.id, {
        productName: editingProduct.productName.trim(),
        category: editingProduct.category.trim(),
        weightLabel: editingProduct.weightLabel.trim(),
        stickCount: editingProduct.stickCount.trim(),
        fragrances: editingProduct.fragrances
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        mrp: Number(editingProduct.mrp),
        schemeLabel: editingProduct.schemeLabel.trim(),
        minStockOuters: Number(editingProduct.minStockOuters) || 20,
        isActive: editingProduct.isActive,
      });
      setNotice(`Updated product "${editingProduct.productName.trim()}".`);
      setEditingProduct(null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not update product.');
    } finally {
      setSavingProduct(false);
    }
  };

  const handleCreateAdminShop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateAccount || creatingAdminShop) return;
    setCreatingAdminShop(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      await onCreateAccount({
        ...newAdminShop,
        businessName: newAdminShop.businessName.trim(),
        contactPerson: newAdminShop.contactPerson.trim(),
        phone: newAdminShop.phone.trim(),
        zone: newAdminShop.zone.trim(),
        address: newAdminShop.address.trim(),
        gstin: newAdminShop.gstin.trim().toUpperCase(),
      });
      setNotice(`Added "${newAdminShop.businessName.trim()}" (${newAdminShop.accountType.toUpperCase()}).`);
      setNewAdminShop({
        businessName: '',
        contactPerson: '',
        phone: '',
        accountType: 'retailer',
        zone: '',
        address: '',
        gstin: '',
        potentialTier: 'High',
      });
      setShowAddAdminShop(false);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not add shop.');
    } finally {
      setCreatingAdminShop(false);
    }
  };

  const handleSaveEditedShop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingShop || savingShop) return;
    setSavingShop(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      await onUpdateAccount(editingShop.id, {
        businessName: editingShop.businessName.trim(),
        contactPerson: editingShop.contactPerson.trim(),
        phone: editingShop.phone.trim(),
        accountType: editingShop.accountType,
        zone: editingShop.zone.trim(),
        address: editingShop.address.trim(),
        gstin: editingShop.gstin.trim().toUpperCase(),
        potentialTier: editingShop.potentialTier,
        isActive: editingShop.isActive,
      });
      setNotice(`Updated shop "${editingShop.businessName.trim()}".`);
      setEditingShop(null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not update shop details.');
    } finally {
      setSavingShop(false);
    }
  };

  const handleDeleteShop = async (acc: Account) => {
    if (!onDeleteAccount || deletingShopId) return;
    setDeletingShopId(acc.id);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await onDeleteAccount(acc.id);
      setConfirmDeleteShopId(null);
      setNotice(
        res?.message ||
          (res?.archived
            ? `Archived "${acc.businessName}" (historical orders preserved).`
            : `Deleted "${acc.businessName}".`)
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not delete shop.');
    } finally {
      setDeletingShopId(null);
    }
  };

  const handleExportShopsExcel = async () => {
    if (filteredShops.length === 0 || exportingShops) return;
    setExportingShops(true);
    setErrorMsg(null);
    try {
      const headerStyle = {
        fontWeight: 'bold' as const,
        backgroundColor: '#f4f4f5',
        textColor: '#18181b',
      };
      const headers: Row = [
        { value: 'Shop / Business Name', type: String, ...headerStyle },
        { value: 'Segment (B2C/B2B)', type: String, ...headerStyle },
        { value: 'Tier', type: String, ...headerStyle },
        { value: 'GSTIN', type: String, ...headerStyle },
        { value: 'Contact Person', type: String, ...headerStyle },
        { value: 'Phone', type: String, ...headerStyle },
        { value: 'Zone', type: String, ...headerStyle },
        { value: 'Full Address', type: String, ...headerStyle },
        { value: 'Potential', type: String, ...headerStyle },
        { value: 'Repeat Customer', type: String, ...headerStyle },
        { value: 'Status', type: String, ...headerStyle },
        { value: 'Created (IST)', type: String, ...headerStyle },
      ];
      const rows: Row[] = filteredShops.map((a) => [
        { value: a.businessName, type: String },
        { value: a.accountType === 'retailer' ? 'B2C' : 'B2B', type: String },
        { value: a.accountType.toUpperCase(), type: String },
        { value: a.gstin || '', type: String },
        { value: a.contactPerson || '', type: String },
        { value: a.phone, type: String },
        { value: a.zone, type: String },
        { value: a.address || '', type: String, wrap: true },
        { value: a.potentialTier || 'Standard', type: String },
        { value: a.isRepeatCustomer ? 'Yes' : 'No', type: String },
        { value: a.isActive === false ? 'Archived' : 'Active', type: String },
        { value: a.createdAt ? a.createdAt.slice(0, 10) : '', type: String },
      ]);
      const sheets: Sheet<File>[] = [
        {
          sheet: 'Shops Directory',
          data: [headers, ...rows],
          stickyRowsCount: 1,
          columns: [
            { width: 30 },
            { width: 12 },
            { width: 14 },
            { width: 18 },
            { width: 20 },
            { width: 15 },
            { width: 18 },
            { width: 38 },
            { width: 14 },
            { width: 14 },
            { width: 12 },
            { width: 14 },
          ],
        },
      ];
      const { default: writeXlsxFile } = await import('write-excel-file/browser');
      await writeXlsxFile(sheets).toFile(`bliss-shops-directory-${data.dateIST}.xlsx`);
      setNotice(`Exported ${filteredShops.length} shops to Excel.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not export shops Excel file.');
    } finally {
      setExportingShops(false);
    }
  };

  const openProductEditor = (prod: Product) => {
    setEditingProduct({
      id: prod.id,
      productName: prod.productName,
      category: prod.category,
      weightLabel: prod.weightLabel,
      stickCount: prod.stickCount || '',
      fragrances: prod.fragrances.join(', '),
      mrp: String(Number(prod.mrp)),
      schemeLabel: prod.schemeLabel || '',
      minStockOuters: String(prod.minStockOuters),
      isActive: prod.isActive,
    });
  };

  const openShopEditor = (acc: Account) => {
    setConfirmDeleteShopId(null);
    setEditingShop({
      id: acc.id,
      businessName: acc.businessName,
      contactPerson: acc.contactPerson || '',
      phone: acc.phone,
      accountType: acc.accountType,
      zone: acc.zone,
      address: acc.address || '',
      gstin: acc.gstin || '',
      potentialTier: acc.potentialTier || 'High',
      isActive: acc.isActive !== false,
    });
  };

  return (
    <div className="space-y-6">
      {/* Sub-Section Segmented Control */}
      <div className="inline-flex flex-wrap p-1 bg-zinc-200/70 rounded-xl gap-1">
        <button
          type="button"
          onClick={() => setSection('batches')}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
            section === 'batches'
              ? 'bg-white text-zinc-900 shadow-xs'
              : 'text-zinc-600 hover:text-zinc-900'
          }`}
        >
          Factory Batches ({data.productionBatches.length})
        </button>
        <button
          type="button"
          onClick={() => setSection('materials')}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
            section === 'materials'
              ? 'bg-white text-zinc-900 shadow-xs'
              : 'text-zinc-600 hover:text-zinc-900'
          }`}
        >
          Raw Materials ({data.rawMaterials.length})
        </button>
        <button
          type="button"
          onClick={() => setSection('pricing')}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
            section === 'pricing'
              ? 'bg-white text-zinc-900 shadow-xs'
              : 'text-zinc-600 hover:text-zinc-900'
          }`}
        >
          Products &amp; Pricing ({data.products.length} SKUs)
        </button>
        {canManageData && (
          <button
            type="button"
            onClick={() => setSection('samples')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
              section === 'samples'
                ? 'bg-white text-zinc-900 shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            Sample SKUs ({sampleProducts.length})
          </button>
        )}
        <button
          type="button"
          onClick={() => setSection('team')}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
            section === 'team'
              ? 'bg-white text-zinc-900 shadow-xs'
              : 'text-zinc-600 hover:text-zinc-900'
          }`}
        >
          Team &amp; Roles ({data.users.length})
        </button>
        {canManageData && (
          <button
            type="button"
            onClick={() => setSection('shops')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
              section === 'shops'
                ? 'bg-white text-zinc-900 shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            Shops Data ({data.accounts.length})
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
          {errorMsg}
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* SECTION 1: FACTORY BATCHES */}
      {section === 'batches' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {canLogProduction && (
            <form
              onSubmit={handleLogBatch}
              className="lg:col-span-5 bg-white border border-zinc-200 rounded-2xl p-5 space-y-4"
            >
              <div>
                <h3 className="font-display text-base font-semibold text-zinc-900">
                  Log Daily Factory Batch
                </h3>
                <p className="text-xs text-zinc-500">
                  Credits IN_PRODUCTION outers directly to Finished Goods Inventory
                </p>
              </div>

              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-500 mb-1">Batch Date (IST)</label>
                    <input
                      type="date"
                      value={batchForm.batchDate}
                      onChange={(e) => setBatchForm({ ...batchForm, batchDate: e.target.value })}
                      className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3 text-xs font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-500 mb-1">Outers Produced</label>
                    <NumInput
                      min={1}
                      required
                      value={batchForm.outersProduced}
                      onValueChange={(v) => setBatchForm({ ...batchForm, outersProduced: v })}
                      className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm font-mono-num"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-zinc-500 mb-1">Bliss SKU</label>
                  <select
                    value={batchForm.productId}
                    onChange={(e) => {
                      const pid = Number(e.target.value);
                      const prod = data.products.find((p) => p.id === pid);
                      setBatchForm({
                        ...batchForm,
                        productId: pid,
                        fragrance: prod?.fragrances?.[0] || 'Standard',
                      });
                    }}
                    className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm bg-white"
                  >
                    {activeProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.productName} ({p.weightLabel})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-zinc-500 mb-1">Fragrance Variant</label>
                  <select
                    value={batchForm.fragrance}
                    onChange={(e) => setBatchForm({ ...batchForm, fragrance: e.target.value })}
                    className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm bg-white"
                  >
                    {(selectedBatchProduct?.fragrances || ['Standard']).map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs text-zinc-500 mb-1">Wastage (kg)</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={batchForm.wastageQty}
                      onChange={(e) => {
                        if (isValidNumericDraft(e.target.value, true)) {
                          setBatchForm({ ...batchForm, wastageQty: e.target.value });
                        }
                      }}
                      className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm font-mono-num"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-xs text-zinc-500 mb-1">Wastage Notes</label>
                    <input
                      value={batchForm.wastageNotes}
                      onChange={(e) => setBatchForm({ ...batchForm, wastageNotes: e.target.value })}
                      placeholder="Broken sticks / pouch sealing reject"
                      className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-zinc-500 mb-1">Raw Material Consumed</label>
                  <input
                    value={batchForm.rawMaterialConsumed}
                    onChange={(e) =>
                      setBatchForm({ ...batchForm, rawMaterialConsumed: e.target.value })
                    }
                    className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3 text-xs"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loggingBatch}
                className="w-full min-h-[44px] rounded-xl bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Factory className="w-4 h-4" />
                {loggingBatch ? 'Recording Batch...' : 'Record Batch & Credit Stock'}
              </button>
            </form>
          )}

          <div
            className={`${
              canLogProduction ? 'lg:col-span-7' : 'lg:col-span-12'
            } bg-white border border-zinc-200 rounded-2xl p-5 space-y-4`}
          >
            <div>
              <h3 className="font-display text-base font-semibold text-zinc-900">
                Production Batch History
              </h3>
              <p className="text-xs text-zinc-500">
                Logged factory runs, fragrance batches, and wastage notes
              </p>
            </div>

            {data.productionBatches.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-500 border border-dashed border-zinc-200 rounded-xl">
                No production batches recorded yet. Log your first manufacturing run to credit
                finished goods inventory.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 text-zinc-500">
                      <th className="py-2.5 pr-3 font-medium">Date</th>
                      <th className="py-2.5 pr-3 font-medium">SKU / Fragrance</th>
                      <th className="py-2.5 pr-3 font-medium text-right">Outers</th>
                      <th className="py-2.5 pr-3 font-medium">Wastage</th>
                      <th className="py-2.5 font-medium">Raw Materials</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {data.productionBatches.map((b) => (
                      <tr key={b.id} className="hover:bg-zinc-50/70">
                        <td className="py-3 pr-3 font-mono-num text-zinc-600 whitespace-nowrap">
                          {b.batchDate}
                        </td>
                        <td className="py-3 pr-3">
                          <p className="font-semibold text-zinc-900">{b.productName}</p>
                          <p className="text-zinc-500">{b.fragrance}</p>
                        </td>
                        <td className="py-3 pr-3 text-right font-mono-num font-bold text-emerald-700">
                          +{b.outersProduced}
                        </td>
                        <td className="py-3 pr-3 text-zinc-600">
                          <span className="font-mono-num">{b.wastageQty || 0} kg</span>
                          {b.wastageNotes ? ` · ${b.wastageNotes}` : ''}
                        </td>
                        <td className="py-3 text-zinc-500 max-w-[220px] truncate">
                          {b.rawMaterialConsumed || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 2: RAW MATERIALS TRACKER */}
      {section === 'materials' && (
        <div className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-4">
          <div>
            <h3 className="font-display text-base font-semibold text-zinc-900">
              Factory Raw Material Inventory
            </h3>
            <p className="text-xs text-zinc-500">
              Track unscented bamboo sticks, DEP &amp; fragrance oils, zipper pouches, latkan strips, and master cartons
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 text-zinc-500">
                  <th className="py-2.5 pr-4 font-medium">Raw Material</th>
                  <th className="py-2.5 pr-4 font-medium">Unit</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Current Stock</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Min Reorder</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  {canLogProduction && <th className="py-2.5 font-medium text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {data.rawMaterials.map((rm) => {
                  const draft = rmDrafts[rm.id] || {
                    stock: String(Number(rm.currentStock)),
                    min: String(Number(rm.minReorderLevel)),
                  };
                  const isLow = Number(rm.currentStock) < Number(rm.minReorderLevel);
                  return (
                    <tr key={rm.id} className="hover:bg-zinc-50/70">
                      <td className="py-3 pr-4 font-semibold text-zinc-900">{rm.materialName}</td>
                      <td className="py-3 pr-4 text-zinc-500">{rm.unit}</td>
                      <td className="py-3 pr-4 text-right">
                        {canLogProduction ? (
                          <input
                            type="text"
                            inputMode="decimal"
                            value={draft.stock}
                            onChange={(e) => {
                              if (!isValidNumericDraft(e.target.value, true)) return;
                              setRmDrafts((prev) => ({
                                ...prev,
                                [rm.id]: { ...draft, stock: e.target.value },
                              }));
                            }}
                            className="w-24 border border-zinc-200 rounded-lg px-2 py-1.5 text-right font-mono-num"
                          />
                        ) : (
                          <span className="font-mono-num font-semibold text-zinc-900">
                            {Number(rm.currentStock)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono-num text-zinc-600">
                        {Number(rm.minReorderLevel)}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        {isLow ? (
                          <span className="inline-flex items-center gap-1 text-red-700 font-semibold">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Reorder Needed
                          </span>
                        ) : (
                          <span className="text-emerald-700 font-medium">Sufficient</span>
                        )}
                      </td>
                      {canLogProduction && (
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            disabled={savingRmId === rm.id}
                            onClick={async () => {
                              setSavingRmId(rm.id);
                              setNotice(null);
                              setErrorMsg(null);
                              try {
                                await onUpdateRawMaterial(
                                  rm.id,
                                  Number(draft.stock),
                                  Number(draft.min)
                                );
                                setNotice(`Updated stock for ${rm.materialName}.`);
                              } catch (err: any) {
                                setErrorMsg(err?.message || 'Could not update raw material.');
                              } finally {
                                setSavingRmId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                          >
                            <Save className="w-3 h-3" />
                            {savingRmId === rm.id ? 'Saving' : 'Save'}
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 3: PRODUCTS & 3-TIER MASTER PRICING */}
      {section === 'pricing' && (
        <div className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-zinc-900">
                Master Product Catalog &amp; 3-Tier Rate Card
              </h3>
              <p className="text-xs text-zinc-500">
                Auto-locked in Field Sales cart ·{' '}
                {canManageData
                  ? 'Super Admin / Marketing Coordinator edit mode active'
                  : 'Read-only rate card'}
              </p>
            </div>
            {canManageData && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs text-zinc-600 px-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showArchivedProducts}
                    onChange={(e) => setShowArchivedProducts(e.target.checked)}
                    className="h-3.5 w-3.5 accent-amber-800"
                  />
                  Show Archived
                </label>
                {onRecalculateMargins && (
                  <button
                    type="button"
                    disabled={syncingMargins}
                    onClick={async () => {
                      setSyncingMargins(true);
                      setErrorMsg(null);
                      try {
                        await onRecalculateMargins();
                        setPriceDrafts({});
                        setNotice('Synced all SKUs to 11.5% Wholesaler & 16% Distributor margins.');
                      } catch (err: any) {
                        setErrorMsg(err?.message || 'Failed to sync uniform margins.');
                      } finally {
                        setSyncingMargins(false);
                      }
                    }}
                    className="min-h-[38px] px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {syncingMargins ? 'Syncing...' : 'Sync 11.5% / 16% Margins'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowAddProduct((prev) => !prev)}
                  className="min-h-[38px] px-3.5 py-2 rounded-xl bg-amber-800 hover:bg-amber-900 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  {showAddProduct ? 'Close Form' : 'Add New Product'}
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-emerald-950">
              <p className="font-semibold">Uniform Margin &amp; Wholesaler MOQ Policy</p>
              <p className="text-[11px] text-emerald-800 mt-0.5">
                Wholesaler = <strong>11.5%</strong> off Retailer Excl-GST · Distributor = <strong>16%</strong> off Retailer Excl-GST.
                New Wholesalers get a 1-time <strong>₹5,000</strong> Trial MOQ; subsequent orders require <strong>₹20,000</strong> MOQ (below MOQ automatically bills at Retailer rate).
              </p>
            </div>
            <div
              className={`rounded-xl border px-3.5 py-2.5 ${
                sankrantiOfferEnabled
                  ? 'border-amber-200 bg-amber-50/80 text-amber-950'
                  : 'border-zinc-200 bg-zinc-50 text-zinc-800'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <p className="font-semibold">
                    Makar Sankranti Offer (6 Dec 2026 – 14 Jan 2027 · Retailers Only)
                  </p>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      sankrantiOfferEnabled
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        : 'bg-zinc-200 text-zinc-700'
                    }`}
                  >
                    {sankrantiOfferEnabled ? 'ON · Free Latkan Active' : 'OFF · Regular Rate'}
                  </span>
                </div>
                {canToggleSankranti && onToggleSankrantiOffer && (
                  <button
                    type="button"
                    disabled={togglingSankranti}
                    onClick={async () => {
                      const next = !sankrantiOfferEnabled;
                      setTogglingSankranti(true);
                      setErrorMsg(null);
                      try {
                        await onToggleSankrantiOffer(next);
                        setNotice(
                          next
                            ? 'Makar Sankranti Offer turned ON — eligible Retailer orders now include Free Latkan pieces.'
                            : 'Makar Sankranti Offer turned OFF — all orders now proceed at Regular Rate (0 Free Latkan pieces).'
                        );
                      } catch (err: any) {
                        setErrorMsg(err?.message || 'Could not update Sankranti Offer status.');
                      } finally {
                        setTogglingSankranti(false);
                      }
                    }}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold text-white transition-colors cursor-pointer disabled:opacity-50 ${
                      sankrantiOfferEnabled
                        ? 'bg-zinc-800 hover:bg-zinc-900'
                        : 'bg-emerald-700 hover:bg-emerald-800'
                    }`}
                  >
                    {togglingSankranti
                      ? 'Saving...'
                      : sankrantiOfferEnabled
                      ? 'Turn OFF (Use Regular Rate)'
                      : 'Turn ON Sankranti Offer'}
                  </button>
                )}
              </div>
              <p className={`text-[11px] mt-0.5 ${sankrantiOfferEnabled ? 'text-amber-900' : 'text-zinc-600'}`}>
                {sankrantiOfferEnabled ? (
                  <>
                    <strong>115g Zipper / Mixed 115g:</strong> 1→6, 2→18, 4→40 Free Latkan Pcs ·{' '}
                    <strong>20g Latkan Reg/Prem &amp; Mixed 20gm Latkan:</strong> 1→6, 3→12, 6→18 Free Latkan Pcs.
                  </>
                ) : (
                  'Paused by Super Admin — orders proceed with standard catalog Regular Rates and 0 Free Latkan pieces.'
                )}
              </p>
            </div>
          </div>

          {canManageData && showAddProduct && (
            <form
              onSubmit={handleCreateProductSubmit}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-4 rounded-xl bg-zinc-50 border border-zinc-200/80"
            >
              <input
                required
                value={newProductForm.productName}
                onChange={(e) =>
                  setNewProductForm({ ...newProductForm, productName: e.target.value })
                }
                placeholder="Product / SKU Name *"
                className="min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              />
              <input
                required
                value={newProductForm.category}
                onChange={(e) =>
                  setNewProductForm({ ...newProductForm, category: e.target.value })
                }
                placeholder="Category (e.g. Combo Packs) *"
                className="min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              />
              <input
                required
                value={newProductForm.weightLabel}
                onChange={(e) =>
                  setNewProductForm({ ...newProductForm, weightLabel: e.target.value })
                }
                placeholder="Weight / Pack (e.g. 115 Gm) *"
                className="min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              />
              <input
                value={newProductForm.stickCount}
                onChange={(e) =>
                  setNewProductForm({ ...newProductForm, stickCount: e.target.value })
                }
                placeholder="Sticks / Pack (optional)"
                className="min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              />
              <input
                required
                value={newProductForm.fragrances}
                onChange={(e) =>
                  setNewProductForm({ ...newProductForm, fragrances: e.target.value })
                }
                placeholder="Fragrances (comma separated) *"
                className="sm:col-span-2 min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              />
              <input
                value={newProductForm.schemeLabel}
                onChange={(e) =>
                  setNewProductForm({ ...newProductForm, schemeLabel: e.target.value })
                }
                placeholder="Scheme Label (e.g. 1 Outer = 24+4)"
                className="min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              />
              <input
                required
                type="text"
                inputMode="decimal"
                value={newProductForm.mrp}
                onChange={(e) => {
                  if (isValidNumericDraft(e.target.value, true)) {
                    setNewProductForm({ ...newProductForm, mrp: e.target.value });
                  }
                }}
                placeholder="MRP (₹) *"
                className="min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs font-mono-num bg-white"
              />
              <input
                type="text"
                inputMode="decimal"
                value={newProductForm.retailerRate}
                onChange={(e) => {
                  if (isValidNumericDraft(e.target.value, true)) {
                    setNewProductForm({ ...newProductForm, retailerRate: e.target.value });
                  }
                }}
                placeholder="Retailer Rate (defaults MRP)"
                className="min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs font-mono-num bg-white"
              />
              <input
                type="text"
                inputMode="decimal"
                value={newProductForm.wholesalerRate}
                onChange={(e) => {
                  if (isValidNumericDraft(e.target.value, true)) {
                    setNewProductForm({ ...newProductForm, wholesalerRate: e.target.value });
                  }
                }}
                placeholder="Wholesaler Rate (defaults Retailer)"
                className="min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs font-mono-num bg-white"
              />
              <input
                type="text"
                inputMode="decimal"
                value={newProductForm.distributorRate}
                onChange={(e) => {
                  if (isValidNumericDraft(e.target.value, true)) {
                    setNewProductForm({ ...newProductForm, distributorRate: e.target.value });
                  }
                }}
                placeholder="Distributor Rate (defaults Wholesaler)"
                className="min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs font-mono-num bg-white"
              />
              <button
                type="submit"
                disabled={creatingProduct}
                className="min-h-[40px] rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold px-4 cursor-pointer"
              >
                {creatingProduct ? 'Adding...' : 'Save New Product'}
              </button>
            </form>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 text-zinc-500">
                  <th className="py-2.5 pr-4 font-medium">SKU / Category</th>
                  <th className="py-2.5 pr-4 font-medium">Pack &amp; Scheme</th>
                  <th className="py-2.5 pr-4 font-medium text-right">MRP</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Retailer (₹)</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Wholesaler (₹)</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Distributor (₹)</th>
                  {canManageData && <th className="py-2.5 font-medium text-right">Product</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {data.products
                  .filter((prod) => showArchivedProducts || prod.isActive)
                  .map((prod) => {
                  const tiers = (['retailer', 'wholesaler', 'distributor'] as const).map((t) =>
                    data.prices.find((pr) => pr.productId === prod.id && pr.tier === t)
                  );
                  return (
                    <tr key={prod.id} className="hover:bg-zinc-50/70">
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-zinc-900">
                          {prod.productName}
                          {!prod.isActive && (
                            <span className="ml-2 px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-[10px]">
                              Inactive
                            </span>
                          )}
                        </p>
                        <p className="text-zinc-500">
                          {prod.category} · {prod.fragrances.length} fragrances
                        </p>
                      </td>
                      <td className="py-3 pr-4">
                        <p className="text-zinc-800">
                          {prod.weightLabel}
                          {prod.stickCount ? ` · ${prod.stickCount} sticks` : ''}
                        </p>
                        <p className="text-amber-900 font-medium">{prod.schemeLabel || 'Standard'}</p>
                      </td>
                      <td className="py-3 pr-4 text-right font-mono-num text-zinc-600">
                        {formatINR(prod.mrp)}
                      </td>
                      {tiers.map((pr, idx) => {
                        if (!pr) {
                          return (
                            <td key={idx} className="py-3 pr-4 text-right text-zinc-400">
                              —
                            </td>
                          );
                        }
                        const draft = priceDrafts[pr.id] || {
                          rate: String(Number(pr.priceWithScheme)),
                          without:
                            pr.priceWithoutScheme !== null
                              ? String(Number(pr.priceWithoutScheme))
                              : '',
                          notes: pr.notes || '',
                        };
                        return (
                          <td key={pr.id} className="py-3 pr-4 text-right align-top">
                            {canManageData ? (
                              <div className="inline-flex flex-col items-end gap-1">
                                <div className="inline-flex items-center gap-1 justify-end">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={draft.rate}
                                    onChange={(e) => {
                                      if (!isValidNumericDraft(e.target.value, true)) return;
                                      setPriceDrafts((prev) => ({
                                        ...prev,
                                        [pr.id]: { ...draft, rate: e.target.value },
                                      }));
                                    }}
                                    title="With-scheme outer rate"
                                    className="w-20 border border-zinc-200 rounded-lg px-2 py-1 text-right font-mono-num"
                                  />
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={draft.without}
                                    placeholder="w/o"
                                    onChange={(e) => {
                                      if (!isValidNumericDraft(e.target.value, true)) return;
                                      setPriceDrafts((prev) => ({
                                        ...prev,
                                        [pr.id]: { ...draft, without: e.target.value },
                                      }));
                                    }}
                                    title="Without-scheme unit rate (optional)"
                                    className="w-16 border border-zinc-200 rounded-lg px-2 py-1 text-right font-mono-num text-[11px]"
                                  />
                                </div>
                                <input
                                  type="text"
                                  value={draft.notes}
                                  placeholder="Notes"
                                  onChange={(e) =>
                                    setPriceDrafts((prev) => ({
                                      ...prev,
                                      [pr.id]: { ...draft, notes: e.target.value },
                                    }))
                                  }
                                  className="w-36 border border-zinc-200 rounded-lg px-2 py-0.5 text-[11px] text-right"
                                />
                                {priceDrafts[pr.id] && (
                                  <button
                                    type="button"
                                    disabled={savingPriceId === pr.id}
                                    onClick={async () => {
                                      setSavingPriceId(pr.id);
                                      setNotice(null);
                                      setErrorMsg(null);
                                      try {
                                        const withoutNum =
                                          draft.without.trim() === ''
                                            ? null
                                            : Number(draft.without);
                                        await onUpdatePrice(
                                          pr.id,
                                          Number(draft.rate),
                                          withoutNum,
                                          draft.notes
                                        );
                                        setPriceDrafts((prev) => {
                                          const copy = { ...prev };
                                          delete copy[pr.id];
                                          return copy;
                                        });
                                        setNotice(`Updated ${pr.tier} rate for ${prod.productName}.`);
                                      } catch (err: any) {
                                        setErrorMsg(err?.message || 'Could not update rate.');
                                      } finally {
                                        setSavingPriceId(null);
                                      }
                                    }}
                                    className="px-2 py-1 rounded bg-amber-800 text-white text-[11px] font-semibold cursor-pointer"
                                  >
                                    {savingPriceId === pr.id ? 'Saving' : 'Save'}
                                  </button>
                                )}
                              </div>
                            ) : (
                              <div>
                                <span className="font-mono-num font-semibold text-zinc-900">
                                  {formatINR(pr.priceWithScheme)}
                                </span>
                                {pr.notes && (
                                  <p className="text-[11px] text-zinc-400 mt-0.5">{pr.notes}</p>
                                )}
                              </div>
                            )}
                          </td>
                        );
                      })}
                      {canManageData && (
                        <td className="py-3 text-right align-top">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openProductEditor(prod)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 font-medium cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              Edit
                            </button>
                            {onDeleteProduct && (
                              <button
                                type="button"
                                disabled={deletingProductId === prod.id}
                                onClick={async () => {
                                  if (
                                    !window.confirm(
                                      `Delete or archive "${prod.productName}"?\n\n• If it was never used on any order, invoice, or stock batch, it will be deleted permanently.\n• If it has past orders or invoices, it will be safely marked Inactive/Archived so invoices stay 100% intact.`
                                    )
                                  ) {
                                    return;
                                  }
                                  setDeletingProductId(prod.id);
                                  setNotice(null);
                                  setErrorMsg(null);
                                  try {
                                    const res = await onDeleteProduct(prod.id);
                                    setNotice(
                                      res?.message ||
                                        `Updated "${prod.productName}" cleanly without affecting past invoices.`
                                    );
                                  } catch (err: any) {
                                    setErrorMsg(
                                      err?.message || 'Could not remove or archive product.'
                                    );
                                  } finally {
                                    setDeletingProductId(null);
                                  }
                                }}
                                title="Safely delete unused SKU or archive if used in orders/invoices"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-700 font-medium cursor-pointer disabled:opacity-50"
                              >
                                <Trash2 className="w-3 h-3" />
                                {deletingProductId === prod.id ? '...' : 'Delete'}
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION: SAMPLE SKUs (SUPER ADMIN ONLY) */}
      {section === 'samples' && canManageData && (
        <div className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-5">
          <div>
            <h3 className="font-display text-base font-semibold text-zinc-900">
              Sample Product SKUs &amp; Fragrances (Super Admin)
            </h3>
            <p className="text-xs text-zinc-500">
              Add, edit, or delete single-piece sample product names and fragrances shown in Field Sales (&ldquo;Sample given&rdquo;).
            </p>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newSampleSku.productName.trim() || creatingSampleSku) return;
              setCreatingSampleSku(true);
              setErrorMsg(null);
              setNotice(null);
              try {
                await onCreateSampleProduct({
                  productName: newSampleSku.productName.trim(),
                  weightLabel: newSampleSku.weightLabel.trim() || 'Single Piece',
                  fragrances: newSampleSku.fragrances.trim() || 'Standard',
                });
                setNotice(`Added sample SKU "${newSampleSku.productName.trim()}".`);
                setNewSampleSku({
                  productName: '',
                  weightLabel: 'Single Piece',
                  fragrances: 'Chandan, Rose, Mogra',
                });
              } catch (err: any) {
                setErrorMsg(err?.message || 'Could not add sample SKU.');
              } finally {
                setCreatingSampleSku(false);
              }
            }}
            className="grid grid-cols-1 sm:grid-cols-12 gap-3 p-4 rounded-xl bg-emerald-50/40 border border-emerald-200"
          >
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                Sample Product Name *
              </label>
              <input
                required
                value={newSampleSku.productName}
                onChange={(e) =>
                  setNewSampleSku({ ...newSampleSku, productName: e.target.value })
                }
                placeholder="e.g. Zipper 115g Sample"
                className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                Pack / Weight Label
              </label>
              <input
                value={newSampleSku.weightLabel}
                onChange={(e) =>
                  setNewSampleSku({ ...newSampleSku, weightLabel: e.target.value })
                }
                placeholder="Single Piece / 20 Gm"
                className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                Fragrances (comma separated) *
              </label>
              <input
                required
                value={newSampleSku.fragrances}
                onChange={(e) =>
                  setNewSampleSku({ ...newSampleSku, fragrances: e.target.value })
                }
                placeholder="Chandan, Rose, Mogra"
                className="w-full min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              />
            </div>
            <div className="sm:col-span-2 flex items-end">
              <button
                type="submit"
                disabled={creatingSampleSku}
                className="w-full min-h-[40px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {creatingSampleSku ? 'Adding...' : 'Add Sample SKU'}
              </button>
            </div>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 text-zinc-500">
                  <th className="py-2.5 pr-4 font-medium">Sample Product Name</th>
                  <th className="py-2.5 pr-4 font-medium">Pack Label</th>
                  <th className="py-2.5 pr-4 font-medium">Fragrances</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {sampleProducts.map((sp) => {
                  const isEditing = editingSampleSku?.id === sp.id;
                  const isConfirmingDel = confirmDeleteSampleId === sp.id;
                  return (
                    <tr key={sp.id} className="hover:bg-zinc-50/70">
                      <td className="py-3 pr-4 align-top">
                        {isEditing ? (
                          <input
                            value={editingSampleSku.productName}
                            onChange={(e) =>
                              setEditingSampleSku({
                                ...editingSampleSku,
                                productName: e.target.value,
                              })
                            }
                            className="w-full min-w-[160px] min-h-[34px] border border-amber-400 rounded-lg px-2.5 text-xs bg-white"
                          />
                        ) : (
                          <span className="font-semibold text-zinc-900">{sp.productName}</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 align-top">
                        {isEditing ? (
                          <input
                            value={editingSampleSku.weightLabel}
                            onChange={(e) =>
                              setEditingSampleSku({
                                ...editingSampleSku,
                                weightLabel: e.target.value,
                              })
                            }
                            className="w-28 min-h-[34px] border border-zinc-200 rounded-lg px-2.5 text-xs bg-white"
                          />
                        ) : (
                          <span className="text-zinc-600">{sp.weightLabel}</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 align-top">
                        {isEditing ? (
                          <input
                            value={editingSampleSku.fragrances}
                            onChange={(e) =>
                              setEditingSampleSku({
                                ...editingSampleSku,
                                fragrances: e.target.value,
                              })
                            }
                            placeholder="Comma separated"
                            className="w-full min-w-[200px] min-h-[34px] border border-zinc-200 rounded-lg px-2.5 text-xs bg-white"
                          />
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {sp.fragrances.map((f) => (
                              <span
                                key={f}
                                className="px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700 text-[11px]"
                              >
                                {f}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-4 align-top">
                        {isEditing ? (
                          <label className="inline-flex items-center gap-1.5 text-xs text-zinc-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={editingSampleSku.isActive}
                              onChange={(e) =>
                                setEditingSampleSku({
                                  ...editingSampleSku,
                                  isActive: e.target.checked,
                                })
                              }
                              className="w-3.5 h-3.5 accent-emerald-700"
                            />
                            Active
                          </label>
                        ) : (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              sp.isActive
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-zinc-200 text-zinc-600'
                            }`}
                          >
                            {sp.isActive ? 'Active' : 'Hidden'}
                          </span>
                        )}
                      </td>
                      <td className="py-3 text-right align-top whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={savingSampleSku}
                              onClick={async () => {
                                if (!editingSampleSku.productName.trim()) return;
                                setSavingSampleSku(true);
                                setErrorMsg(null);
                                try {
                                  await onUpdateSampleProduct(sp.id, {
                                    productName: editingSampleSku.productName.trim(),
                                    weightLabel:
                                      editingSampleSku.weightLabel.trim() || 'Single Piece',
                                    fragrances: editingSampleSku.fragrances.trim() || 'Standard',
                                    isActive: editingSampleSku.isActive,
                                  });
                                  setEditingSampleSku(null);
                                  setNotice(`Updated sample SKU "${editingSampleSku.productName.trim()}".`);
                                } catch (err: any) {
                                  setErrorMsg(err?.message || 'Could not update sample SKU.');
                                } finally {
                                  setSavingSampleSku(false);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-700 text-white font-semibold cursor-pointer"
                            >
                              <Save className="w-3 h-3" />
                              {savingSampleSku ? 'Saving...' : 'Save'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingSampleSku(null)}
                              className="px-2 py-1 rounded-lg border border-zinc-200 text-zinc-600 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : isConfirmingDel ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={deletingSampleId === sp.id}
                              onClick={async () => {
                                setDeletingSampleId(sp.id);
                                setErrorMsg(null);
                                try {
                                  await onDeleteSampleProduct(sp.id);
                                  setConfirmDeleteSampleId(null);
                                  setNotice(`Deleted sample SKU "${sp.productName}".`);
                                } catch (err: any) {
                                  setErrorMsg(err?.message || 'Could not delete sample SKU.');
                                } finally {
                                  setDeletingSampleId(null);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer"
                            >
                              {deletingSampleId === sp.id ? 'Deleting...' : 'Confirm Delete'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSampleId(null)}
                              className="px-2 py-1 rounded-lg border border-zinc-200 text-zinc-600 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEditSampleSku(sp)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 font-medium cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingSampleSku(null);
                                setConfirmDeleteSampleId(sp.id);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-200 bg-red-50/70 hover:bg-red-100 text-red-700 font-medium cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              Delete
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {sampleProducts.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-zinc-500">
                      No sample SKUs configured yet. Add one above for Field Reps.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 4: TEAM & ROLES */}
      {section === 'team' && (
        <div className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-5">
          <div>
            <h3 className="font-display text-base font-semibold text-zinc-900">
              Team Directory &amp; Role Assignments
            </h3>
            <p className="text-xs text-zinc-500">
              10-role hierarchy: Super Admin · Admin · Owner · Marketing Coordinator · Sales Manager · Accountant · Field Sales Representative · Factory Supervisor · Dispatch Person · Delivery Person
            </p>
          </div>

          {teamError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {teamError}
            </div>
          )}

          {canManageTeam && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (creatingUser) return;
                setTeamError(null);
                setCreatingUser(true);
                try {
                  await onCreateUser(newUserForm);
                  setNotice(`Added team member ${newUserForm.fullName}.`);
                  setNewUserForm({
                    fullName: '',
                    phone: '',
                    email: '',
                    role: 'sales_rep',
                    assignedZone: '',
                    password: '',
                  });
                } catch (err: any) {
                  setTeamError(err?.message || 'Could not create team member.');
                } finally {
                  setCreatingUser(false);
                }
              }}
              className="grid grid-cols-1 sm:grid-cols-12 gap-3 p-4 rounded-xl bg-zinc-50 border border-zinc-200/80"
            >
              <input
                required
                value={newUserForm.fullName}
                onChange={(e) => setNewUserForm({ ...newUserForm, fullName: e.target.value })}
                placeholder="Full Name *"
                className="sm:col-span-4 min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              />
              <input
                required
                value={newUserForm.phone}
                onChange={(e) => setNewUserForm({ ...newUserForm, phone: e.target.value })}
                placeholder="Mobile Number *"
                className="sm:col-span-4 min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white font-mono-num"
              />
              <input
                type="email"
                value={newUserForm.email}
                onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })}
                placeholder="Email (optional)"
                className="sm:col-span-4 min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              />
              <select
                value={newUserForm.role}
                onChange={(e) =>
                  setNewUserForm({ ...newUserForm, role: e.target.value as UserRole })
                }
                className="sm:col-span-4 min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              >
                <option value="sales_rep">Field Sales Representative</option>
                <option value="dispatch">Dispatch Person</option>
                <option value="delivery">Delivery Person</option>
                <option value="accountant">Accountant (Billing)</option>
                <option value="sales_manager">Sales Manager</option>
                <option value="marketing_manager">Marketing Manager</option>
                <option value="marketing_manager_2">Area / Field Marketing Manager</option>
                <option value="production">Factory Supervisor</option>
                <option value="marketing_coordinator">Marketing Coordinator</option>
                <option value="admin">Admin</option>
                <option value="owner">Owner (Chairman)</option>
                {isSuperAdmin && <option value="superadmin">Super Admin</option>}
              </select>
              <input
                value={newUserForm.assignedZone}
                onChange={(e) => setNewUserForm({ ...newUserForm, assignedZone: e.target.value })}
                placeholder="Default Zone (optional)"
                className="sm:col-span-4 min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              />
              <input
                type="password"
                required
                minLength={6}
                value={newUserForm.password}
                onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })}
                placeholder="Initial Password (min 6 chars) *"
                className="sm:col-span-4 min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              />
              <button
                type="submit"
                disabled={creatingUser}
                className="sm:col-span-12 min-h-[40px] rounded-lg bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                {creatingUser ? 'Adding Team Member...' : 'Add Team Member'}
              </button>
            </form>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 text-zinc-500">
                  <th className="py-2.5 pr-4 font-medium">Team Member</th>
                  <th className="py-2.5 pr-4 font-medium">Phone / Email</th>
                  <th className="py-2.5 pr-4 font-medium">Role</th>
                  <th className="py-2.5 pr-4 font-medium">Default Zone</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  {canManageTeam && <th className="py-2.5 pr-4 font-medium">Reset Password</th>}
                  {canManageTeam && <th className="py-2.5 font-medium text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {data.users.map((u) => {
                  const draft = userDrafts[u.id] || {
                    fullName: u.fullName,
                    phone: u.phone,
                    email: u.email || '',
                    role: u.role,
                    zone: u.assignedZone || '',
                    newPassword: '',
                    isActive: u.isActive,
                  };
                  const canEditThisUser =
                    canManageTeam && (u.role !== 'superadmin' || isSuperAdmin);
                  return (
                    <tr key={u.id} className="hover:bg-zinc-50/70 align-top">
                      <td className="py-3 pr-4">
                        <div className="flex items-start gap-2.5">
                          <div className="flex flex-col items-center gap-1 shrink-0">
                            <UserAvatar name={u.fullName} avatarUrl={u.avatarUrl} size="md" />
                            {isSuperAdmin && activeRole === 'superadmin' && onUploadUserAvatar && (
                              <div className="flex items-center gap-1">
                                <label
                                  className={`px-1.5 py-0.5 rounded border border-zinc-200 bg-white hover:bg-zinc-100 text-[10px] font-semibold text-zinc-700 inline-flex items-center gap-1 cursor-pointer ${
                                    avatarBusyUserId === u.id ? 'opacity-50 pointer-events-none' : ''
                                  }`}
                                  title="Upload / Change Profile Photo (Super Admin only)"
                                >
                                  <Camera className="w-2.5 h-2.5" />
                                  {avatarBusyUserId === u.id ? '...' : u.avatarUrl ? 'Change' : 'Photo'}
                                  <input
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    disabled={avatarBusyUserId === u.id}
                                    onChange={async (e) => {
                                      const file = e.target.files?.[0];
                                      e.target.value = '';
                                      if (!file) return;
                                      setAvatarBusyUserId(u.id);
                                      setTeamError(null);
                                      setNotice(null);
                                      try {
                                        const compressed = await compressAvatarToSquareJpeg(file);
                                        await onUploadUserAvatar(u.id, compressed.dataUrl);
                                        setNotice(
                                          `Updated profile photo for ${u.fullName} (${compressed.compressedKB} KB).`
                                        );
                                      } catch (err: any) {
                                        setTeamError(
                                          err?.message || 'Could not upload profile photo.'
                                        );
                                      } finally {
                                        setAvatarBusyUserId(null);
                                      }
                                    }}
                                  />
                                </label>
                                {u.avatarUrl && onRemoveUserAvatar && (
                                  <button
                                    type="button"
                                    disabled={avatarBusyUserId === u.id}
                                    onClick={async () => {
                                      setAvatarBusyUserId(u.id);
                                      setTeamError(null);
                                      setNotice(null);
                                      try {
                                        await onRemoveUserAvatar(u.id);
                                        setNotice(`Removed profile photo for ${u.fullName}.`);
                                      } catch (err: any) {
                                        setTeamError(
                                          err?.message || 'Could not remove profile photo.'
                                        );
                                      } finally {
                                        setAvatarBusyUserId(null);
                                      }
                                    }}
                                    className="p-0.5 rounded border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 cursor-pointer disabled:opacity-50"
                                    title="Remove profile photo"
                                  >
                                    <X className="w-2.5 h-2.5" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                          {canEditThisUser && canManageData ? (
                            <div className="space-y-1">
                              <input
                                value={draft.fullName}
                                onChange={(e) =>
                                  setUserDrafts((prev) => ({
                                    ...prev,
                                    [u.id]: { ...draft, fullName: e.target.value },
                                  }))
                                }
                                className="border border-zinc-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold w-36"
                              />
                              {u.id === data.currentUser.id && (
                                <span className="block text-[10px] font-semibold text-amber-800">
                                  Currently signed-in account
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="font-semibold text-zinc-900">
                              {u.fullName}
                              {!u.isActive && (
                                <span className="ml-2 px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-[10px]">
                                  Inactive
                                </span>
                              )}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 pr-4 font-mono-num text-zinc-600">
                        {canEditThisUser && canManageData ? (
                          <div className="space-y-1">
                            <input
                              value={draft.phone}
                              onChange={(e) =>
                                setUserDrafts((prev) => ({
                                  ...prev,
                                  [u.id]: { ...draft, phone: e.target.value },
                                }))
                              }
                              className="border border-zinc-200 rounded-lg px-2 py-1 text-xs w-36"
                            />
                            <input
                              type="email"
                              value={draft.email}
                              placeholder="Email (optional)"
                              onChange={(e) =>
                                setUserDrafts((prev) => ({
                                  ...prev,
                                  [u.id]: { ...draft, email: e.target.value },
                                }))
                              }
                              className="block border border-zinc-200 rounded-lg px-2 py-1 text-[11px] w-36 font-sans"
                            />
                          </div>
                        ) : (
                          <>
                            <p>{u.phone}</p>
                            {u.email && <p className="text-[11px] text-zinc-400">{u.email}</p>}
                          </>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        {canEditThisUser ? (
                          <select
                            value={draft.role}
                            onChange={(e) =>
                              setUserDrafts((prev) => ({
                                ...prev,
                                [u.id]: { ...draft, role: e.target.value as UserRole },
                              }))
                            }
                            className="border border-zinc-200 rounded-lg px-2 py-1.5 bg-white text-xs"
                          >
                            {isSuperAdmin && <option value="superadmin">Super Admin</option>}
                            <option value="admin">Admin</option>
                            <option value="owner">Owner (Chairman)</option>
                            <option value="marketing_coordinator">Marketing Coordinator</option>
                            <option value="marketing_manager">Marketing Manager</option>
                            <option value="marketing_manager_2">Area / Field Marketing Manager</option>
                            <option value="sales_manager">Sales Manager</option>
                            <option value="sales_rep">Field Sales Representative</option>
                            <option value="dispatch">Dispatch Person</option>
                            <option value="delivery">Delivery Person</option>
                            <option value="accountant">Accountant (Billing)</option>
                            <option value="production">Factory Supervisor</option>
                          </select>
                        ) : (
                          <span className="text-zinc-700">{roleLabels[u.role] || u.role}</span>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        {canEditThisUser ? (
                          <input
                            value={draft.zone}
                            onChange={(e) =>
                              setUserDrafts((prev) => ({
                                ...prev,
                                [u.id]: { ...draft, zone: e.target.value },
                              }))
                            }
                            className="border border-zinc-200 rounded-lg px-2.5 py-1.5 text-xs w-36"
                          />
                        ) : (
                          <span className="text-zinc-600">{u.assignedZone || '—'}</span>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        {canEditThisUser ? (
                          <button
                            type="button"
                            disabled={u.id === data.currentUser.id}
                            onClick={() =>
                              setUserDrafts((prev) => ({
                                ...prev,
                                [u.id]: { ...draft, isActive: !draft.isActive },
                              }))
                            }
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer disabled:opacity-50 ${
                              draft.isActive
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : 'bg-red-50 border-red-200 text-red-700'
                            }`}
                          >
                            {draft.isActive ? 'Active' : 'Inactive'}
                          </button>
                        ) : (
                          <span className={u.isActive ? 'text-emerald-700' : 'text-red-700'}>
                            {u.isActive ? 'Active' : 'Inactive'}
                          </span>
                        )}
                      </td>
                      {canManageTeam && (
                        <td className="py-3 pr-4">
                          {canEditThisUser ? (
                            <input
                              type="password"
                              value={draft.newPassword}
                              onChange={(e) =>
                                setUserDrafts((prev) => ({
                                  ...prev,
                                  [u.id]: { ...draft, newPassword: e.target.value },
                                }))
                              }
                              placeholder="Optional new password"
                              className="border border-zinc-200 rounded-lg px-2.5 py-1.5 text-xs w-36"
                            />
                          ) : (
                            <span className="text-zinc-400">—</span>
                          )}
                        </td>
                      )}
                      {canManageTeam && (
                        <td className="py-3 text-right">
                          {canEditThisUser && (
                            <button
                              type="button"
                              disabled={savingUserId === u.id}
                              onClick={async () => {
                                setSavingUserId(u.id);
                                setNotice(null);
                                setTeamError(null);
                                try {
                                  await onUpdateUserRole(u.id, {
                                    ...(canManageData
                                      ? {
                                          fullName: draft.fullName.trim(),
                                          phone: draft.phone.trim(),
                                          email: draft.email.trim(),
                                        }
                                      : {}),
                                    role: draft.role,
                                    assignedZone: draft.zone,
                                    ...(draft.newPassword
                                      ? { newPassword: draft.newPassword }
                                      : {}),
                                    isActive: draft.isActive,
                                  });
                                  setUserDrafts((prev) => {
                                    const copy = { ...prev };
                                    delete copy[u.id];
                                    return copy;
                                  });
                                  setNotice(`Updated settings for ${draft.fullName || u.fullName}.`);
                                } catch (err: any) {
                                  setTeamError(err?.message || 'Could not update user.');
                                } finally {
                                  setSavingUserId(null);
                                }
                              }}
                              className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                            >
                              {savingUserId === u.id ? 'Saving' : 'Save'}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 5: SHOPS DATA MANAGEMENT (SUPER ADMIN & MARKETING COORDINATOR) */}
      {section === 'shops' && canManageData && (
        <div className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-zinc-900">
                Shops &amp; Outlets Data Management ({filteredShops.length})
              </h3>
              <p className="text-xs text-zinc-500">
                Add, edit, or delete/archive shops (B2C Retailers &amp; B2B Wholesalers/Distributors), manage GSTIN numbers, or export to Excel
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isSuperAdmin && (
                <label className="inline-flex items-center gap-1.5 text-xs text-zinc-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showArchivedShops}
                    onChange={(e) => setShowArchivedShops(e.target.checked)}
                    className="h-3.5 w-3.5 accent-amber-800"
                  />
                  Show Archived
                </label>
              )}
              {onCreateAccount && (
                <button
                  type="button"
                  onClick={() => setShowAddAdminShop((v) => !v)}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-amber-800 hover:bg-amber-900 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  {showAddAdminShop ? 'Close Add Form' : 'Add New Shop'}
                </button>
              )}
              <button
                type="button"
                disabled={filteredShops.length === 0 || exportingShops}
                onClick={handleExportShopsExcel}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4" />
                {exportingShops ? 'Exporting...' : 'Export Shops (.xlsx)'}
              </button>
            </div>
          </div>

          {showAddAdminShop && onCreateAccount && (
            <form
              onSubmit={handleCreateAdminShop}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-4 rounded-xl bg-zinc-50 border border-zinc-200/80"
            >
              <input
                required
                value={newAdminShop.businessName}
                onChange={(e) =>
                  setNewAdminShop({ ...newAdminShop, businessName: e.target.value })
                }
                placeholder="Shop / Business Name *"
                className="min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              />
              <input
                required
                value={newAdminShop.phone}
                onChange={(e) => setNewAdminShop({ ...newAdminShop, phone: e.target.value })}
                placeholder="Phone *"
                className="min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white font-mono-num"
              />
              <select
                value={newAdminShop.accountType}
                onChange={(e) =>
                  setNewAdminShop({
                    ...newAdminShop,
                    accountType: e.target.value as CustomerTier,
                  })
                }
                className="min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              >
                <option value="retailer">Retailer (B2C)</option>
                <option value="wholesaler">Wholesaler (B2B)</option>
                <option value="distributor">Distributor (B2B)</option>
              </select>
              <input
                required
                value={newAdminShop.zone}
                onChange={(e) => setNewAdminShop({ ...newAdminShop, zone: e.target.value })}
                placeholder="Market Zone *"
                className="min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              />
              <input
                value={newAdminShop.contactPerson}
                onChange={(e) =>
                  setNewAdminShop({ ...newAdminShop, contactPerson: e.target.value })
                }
                placeholder="Contact Person"
                className="min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              />
              <input
                value={newAdminShop.gstin}
                onChange={(e) =>
                  setNewAdminShop({ ...newAdminShop, gstin: e.target.value.toUpperCase() })
                }
                maxLength={15}
                placeholder="Customer GSTIN (if any)"
                className="min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white font-mono-num uppercase"
              />
              <input
                value={newAdminShop.address}
                onChange={(e) => setNewAdminShop({ ...newAdminShop, address: e.target.value })}
                placeholder="Full Address"
                className="min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white sm:col-span-2"
              />
              <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2">
                <button
                  type="submit"
                  disabled={creatingAdminShop}
                  className="px-4 min-h-[38px] rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  {creatingAdminShop ? 'Saving Shop...' : 'Save Shop Directly'}
                </button>
              </div>
            </form>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={shopSearch}
                onChange={(e) => setShopSearch(e.target.value)}
                placeholder="Search shop name, contact, phone, zone, or address..."
                className="w-full min-h-[38px] pl-9 pr-3 border border-zinc-200 rounded-xl text-xs bg-zinc-50 focus:bg-white focus:outline-none focus:border-amber-700"
              />
            </div>
            <div className="flex items-center gap-1.5">
              {(['all', 'retailer', 'wholesaler', 'distributor'] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setShopTierFilter(tier)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize cursor-pointer ${
                    shopTierFilter === tier
                      ? 'bg-zinc-900 text-white'
                      : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                  }`}
                >
                  {tier}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 text-zinc-500">
                  <th className="py-2.5 pr-4 font-medium">Business Name</th>
                  <th className="py-2.5 pr-4 font-medium">Contact &amp; Phone</th>
                  <th className="py-2.5 pr-4 font-medium">Tier &amp; Potential</th>
                  <th className="py-2.5 pr-4 font-medium">Zone &amp; Address</th>
                  <th className="py-2.5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {filteredShops.map((acc) => (
                  <tr key={acc.id} className={`hover:bg-zinc-50/70 align-top ${acc.isActive === false ? 'opacity-60 bg-zinc-50' : ''}`}>
                    <td className="py-3 pr-4">
                      <span className="font-semibold text-zinc-900 block">{acc.businessName}</span>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            acc.accountType === 'retailer'
                              ? 'bg-zinc-100 text-zinc-700'
                              : 'bg-indigo-100 text-indigo-900'
                          }`}
                        >
                          {acc.accountType === 'retailer' ? 'B2C' : 'B2B'}
                        </span>
                        {acc.gstin && (
                          <span className="text-[10px] font-mono-num text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">
                            GSTIN: {acc.gstin}
                          </span>
                        )}
                        {acc.isActive === false && (
                          <span className="text-[10px] font-semibold text-red-700 bg-red-50 rounded px-1.5 py-0.5">
                            Archived
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-zinc-600">
                      <p>{acc.contactPerson || '—'}</p>
                      <p className="font-mono-num text-zinc-800">{acc.phone}</p>
                    </td>
                    <td className="py-3 pr-4 capitalize text-zinc-700">
                      <p className="font-medium">{acc.accountType}</p>
                      <p className="text-zinc-500">{acc.potentialTier || 'Standard'}</p>
                    </td>
                    <td className="py-3 pr-4 max-w-[280px]">
                      <p className="font-medium text-zinc-800">{acc.zone}</p>
                      <p className="text-zinc-500">{acc.address || '—'}</p>
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openShopEditor(acc)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 font-medium cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" />
                          Edit
                        </button>
                        {isSuperAdmin && onDeleteAccount && acc.isActive !== false && (
                          confirmDeleteShopId === acc.id ? (
                            <span className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingShopId === acc.id}
                                onClick={() => handleDeleteShop(acc)}
                                className="px-2 py-1 rounded-lg bg-red-700 hover:bg-red-800 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                              >
                                {deletingShopId === acc.id ? '...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteShopId(null)}
                                className="px-2 py-1 rounded-lg border border-zinc-200 bg-white text-[11px] text-zinc-600 cursor-pointer"
                              >
                                No
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteShopId(acc.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 font-medium cursor-pointer"
                              title="Delete shop (or archive if orders/bills exist)"
                            >
                              <Trash2 className="w-3 h-3" />
                              Delete
                            </button>
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Edit Product */}
      {editingProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveEditedProduct}
            className="w-full max-w-md bg-white rounded-2xl border border-zinc-200 p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-zinc-900">Edit Product SKU</h3>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="p-1.5 text-zinc-500 hover:bg-zinc-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <input
                required
                value={editingProduct.productName}
                onChange={(e) =>
                  setEditingProduct({ ...editingProduct, productName: e.target.value })
                }
                placeholder="Product Name *"
                className="w-full min-h-[40px] border border-zinc-200 rounded-xl px-3 text-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  value={editingProduct.category}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, category: e.target.value })
                  }
                  placeholder="Category *"
                  className="min-h-[40px] border border-zinc-200 rounded-xl px-3 text-sm"
                />
                <input
                  required
                  value={editingProduct.weightLabel}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, weightLabel: e.target.value })
                  }
                  placeholder="Weight Label *"
                  className="min-h-[40px] border border-zinc-200 rounded-xl px-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  value={editingProduct.stickCount}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, stickCount: e.target.value })
                  }
                  placeholder="Sticks"
                  className="min-h-[40px] border border-zinc-200 rounded-xl px-3 text-sm"
                />
                <input
                  required
                  type="text"
                  inputMode="decimal"
                  value={editingProduct.mrp}
                  onChange={(e) => {
                    if (isValidNumericDraft(e.target.value, true)) {
                      setEditingProduct({ ...editingProduct, mrp: e.target.value });
                    }
                  }}
                  placeholder="MRP (₹) *"
                  className="min-h-[40px] border border-zinc-200 rounded-xl px-3 text-sm font-mono-num"
                />
                <input
                  type="text"
                  inputMode="numeric"
                  value={editingProduct.minStockOuters}
                  onChange={(e) => {
                    if (isValidNumericDraft(e.target.value, false)) {
                      setEditingProduct({ ...editingProduct, minStockOuters: e.target.value });
                    }
                  }}
                  placeholder="Min Stock"
                  className="min-h-[40px] border border-zinc-200 rounded-xl px-3 text-sm font-mono-num"
                />
              </div>
              <input
                value={editingProduct.schemeLabel}
                onChange={(e) =>
                  setEditingProduct({ ...editingProduct, schemeLabel: e.target.value })
                }
                placeholder="Scheme Label"
                className="w-full min-h-[40px] border border-zinc-200 rounded-xl px-3 text-sm"
              />
              <input
                value={editingProduct.fragrances}
                onChange={(e) =>
                  setEditingProduct({ ...editingProduct, fragrances: e.target.value })
                }
                placeholder="Fragrances (comma separated)"
                className="w-full min-h-[40px] border border-zinc-200 rounded-xl px-3 text-sm"
              />
              <label className="flex items-center gap-2 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingProduct.isActive}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, isActive: e.target.checked })
                  }
                  className="w-4 h-4 accent-amber-800 rounded"
                />
                <span className="text-xs font-medium text-zinc-700">Active in Order Booking</span>
              </label>
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="flex-1 min-h-[42px] rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingProduct}
                className="flex-1 min-h-[42px] rounded-xl bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {savingProduct ? 'Saving...' : 'Save Product'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Edit Shop */}
      {editingShop && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveEditedShop}
            className="w-full max-w-md bg-white rounded-2xl border border-zinc-200 p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-zinc-900">
                Edit Shop / Outlet Details
              </h3>
              <button
                type="button"
                onClick={() => setEditingShop(null)}
                className="p-1.5 text-zinc-500 hover:bg-zinc-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <input
                required
                value={editingShop.businessName}
                onChange={(e) => setEditingShop({ ...editingShop, businessName: e.target.value })}
                placeholder="Business / Shop Name *"
                className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  value={editingShop.contactPerson}
                  onChange={(e) =>
                    setEditingShop({ ...editingShop, contactPerson: e.target.value })
                  }
                  placeholder="Contact Person"
                  className="min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm"
                />
                <input
                  required
                  value={editingShop.phone}
                  onChange={(e) => setEditingShop({ ...editingShop, phone: e.target.value })}
                  placeholder="Phone *"
                  className="min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm font-mono-num"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={editingShop.accountType}
                  onChange={(e) =>
                    setEditingShop({
                      ...editingShop,
                      accountType: e.target.value as CustomerTier,
                    })
                  }
                  className="min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm bg-white"
                >
                  <option value="retailer">Retailer</option>
                  <option value="wholesaler">Wholesaler</option>
                  <option value="distributor">Distributor</option>
                </select>
                <select
                  value={editingShop.potentialTier}
                  onChange={(e) =>
                    setEditingShop({ ...editingShop, potentialTier: e.target.value })
                  }
                  className="min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm bg-white"
                >
                  <option value="Very High">Very High</option>
                  <option value="High">High</option>
                  <option value="Medium High">Medium High</option>
                  <option value="Standard">Standard</option>
                </select>
              </div>
              <input
                required
                value={editingShop.zone}
                onChange={(e) => setEditingShop({ ...editingShop, zone: e.target.value })}
                placeholder="Market Zone *"
                className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm"
              />
              <input
                value={editingShop.address}
                onChange={(e) => setEditingShop({ ...editingShop, address: e.target.value })}
                placeholder="Full Address"
                className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm"
              />
              <input
                value={editingShop.gstin}
                onChange={(e) =>
                  setEditingShop({ ...editingShop, gstin: e.target.value.toUpperCase() })
                }
                maxLength={15}
                placeholder="Customer GST Number / GSTIN (if any)"
                className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm font-mono-num uppercase"
              />
              {isSuperAdmin && (
                <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingShop.isActive}
                    onChange={(e) =>
                      setEditingShop({ ...editingShop, isActive: e.target.checked })
                    }
                    className="h-4 w-4 accent-emerald-700"
                  />
                  Shop Active (uncheck to archive from field dropdowns)
                </label>
              )}
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingShop(null)}
                className="flex-1 min-h-[42px] rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingShop}
                className="flex-1 min-h-[42px] rounded-xl bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {savingShop ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
