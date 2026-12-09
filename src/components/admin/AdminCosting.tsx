import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../context/useAuth';
import { useShop } from '../../context/useShop';
import { supabase } from '../../services/supabase';
import { optimizeCloudinaryUrl } from '../../utils/imageOptimization';
import { fetchImportLots, saveImportLots, type ImportLot, type ImportLotProduct } from '../../utils/importLots';
import type { Product } from '../../types';

type StoredLots = { lots: ImportLot[]; error: string };
type SalesByProduct = Record<string, { total: number; sizes: Record<string, number> }>;
type OrderProduct = { id: string | number; cantidad?: number | string; tallaSeleccionada?: string };
type ManualSale = { producto_id: string | number | null; talla: string; cantidad: number };

const STORAGE_KEY = 'antares_import_costing_lots';
const MARGINS = [50, 75, 100, 150];
const TALLAS_ANILLOS = ['5', '6', '7', '8', '9', '10', '11', '12'];
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CATEGORIES = ['Anillos', 'Aretes', 'Collares', 'Piercing', 'Pulseras'];
const CATEGORY_ORDER = ['Anillos', 'Aretes', 'Pulseras', 'Collares', 'Piercings'];
const ACCESSORY_CATEGORIES: Record<string, string> = {
  anillo: 'Anillos',
  anillos: 'Anillos',
  arete: 'Aretes',
  aretes: 'Aretes',
  collar: 'Collares',
  collares: 'Collares',
  piercing: 'Piercing',
  piercings: 'Piercing',
  pulsera: 'Pulseras',
  pulseras: 'Pulseras'
};

const normalizeCategory = (category?: string | null) => (category || '')
  .trim()
  .toLocaleLowerCase('es')
  .replace(/es$/, '')
  .replace(/s$/, '');

const getProductCategory = (product: Product) => product.subcategoria || product.categoria || '';
const isRingProduct = (product: Product) => [product.subcategoria, product.categoria]
  .some(category => category?.trim().toLocaleLowerCase('es') === 'anillos');
const getAccessoryCategory = (product: Product) => [product.subcategoria, product.categoria]
  .map(category => category?.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('es') ?? '')
  .map(category => ACCESSORY_CATEGORIES[category])
  .find((category): category is string => category !== undefined);

const getPurchasedQuantity = (saved: number | string | undefined, manuallySaved: boolean, currentStock: number | string | undefined, sold: number) => {
  const savedQuantity = Math.max(0, Number(saved) || 0);
  const soldQuantity = Math.max(0, Number(sold) || 0);
  if (manuallySaved && (savedQuantity > 0 || soldQuantity === 0)) return savedQuantity;
  return Math.max(0, Number(currentStock) || 0) + soldQuantity;
};

const getDisplayedPurchasedQuantity = (purchased: number, draft: string | undefined) => {
  if (draft === undefined) return purchased;
  const parsed = Number(draft);
  return Number.isFinite(parsed) ? parsed : 0;
};

const getCantidadComprada = (
  product: Product,
  inventory: ImportLotProduct,
  sales: { total: number; sizes: Record<string, number> },
  drafts: Record<string, string> | undefined,
  parseSizes: (sizes: Product['tallas']) => Record<string, number | string>
) => {
  if (isRingProduct(product)) {
    const productSizes = parseSizes(product.tallas);
    const purchasedSizes = Object.fromEntries(TALLAS_ANILLOS.map(size => {
      const purchased = getPurchasedQuantity(
        inventory.sizes[size],
        inventory.manualSizes?.[size] === true,
        productSizes[size],
        sales.sizes[size] || 0
      );
      return [size, getDisplayedPurchasedQuantity(purchased, drafts?.[size])];
    }));
    return {
      purchasedSizes,
      purchasedQuantity: 0,
      cantidadComprada: Object.values(purchasedSizes).reduce((total, quantity) => total + quantity, 0)
    };
  }

  const purchased = getPurchasedQuantity(
    inventory.quantity,
    inventory.manualQuantity === true,
    Number.parseInt(String(product.disponibilidad), 10) || 0,
    sales.total
  );
  const purchasedQuantity = getDisplayedPurchasedQuantity(purchased, drafts?.__total__);
  return {
    purchasedSizes: {},
    purchasedQuantity,
    cantidadComprada: purchasedQuantity
  };
};

const inventoryValue = (value: string) => Math.max(0, Number.parseInt(value, 10) || 0);

const getErrorMessage = (error: unknown) => (
  typeof error === 'object'
  && error !== null
  && 'message' in error
  && typeof error.message === 'string'
    ? error.message
    : error instanceof Error ? error.message : 'Error desconocido'
);

const readStoredLots = (): StoredLots => {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return { lots: [], error: '' };
    const value: unknown = JSON.parse(stored);
    if (!Array.isArray(value)) throw new Error('El formato guardado de lotes no es válido.');
    const lots = value.filter((lot): lot is ImportLot => (
      typeof lot === 'object'
      && lot !== null
      && 'id' in lot && typeof lot.id === 'string'
      && 'nombre' in lot && typeof lot.nombre === 'string'
      && 'productos' in lot && typeof lot.productos === 'object' && lot.productos !== null
    )).map(lot => ({
      id: lot.id,
      nombre: lot.nombre,
      envio: Number(lot.envio) || 0,
      aduana: Number(lot.aduana) || 0,
      empaquesMuestrarios: Number(lot.empaquesMuestrarios) || 0,
      porcentajeSugeridoActivo: MARGINS.includes(Number(lot.porcentajeSugeridoActivo))
        ? Number(lot.porcentajeSugeridoActivo)
        : 50,
      productos: Object.fromEntries(
        Object.entries(lot.productos).filter(([, item]) => typeof item === 'object' && item !== null).map(([id, item]) => {
          const candidate = item as ImportLotProduct;
          return [id, {
            quantity: Math.max(0, Number(candidate.quantity) || 0),
            sizes: Object.fromEntries(
              Object.entries(candidate.sizes || {}).map(([size, quantity]) => [size, Math.max(0, Number(quantity) || 0)])
            ),
            manualQuantity: candidate.manualQuantity === true,
            manualSizes: Object.fromEntries(
              Object.entries(candidate.manualSizes || {}).filter(([, isManual]) => isManual === true)
            )
          }];
        })
      )
    }));
    return { lots, error: '' };
  } catch (error) {
    console.error('No se pudieron leer los lotes de costeo guardados.', error);
    return { lots: [], error: 'No se pudieron leer los lotes guardados. Se intentará iniciar un lote nuevo.' };
  }
};

const createInitialLot = (
  products: Product[],
  parseSizes: (sizes: Product['tallas']) => Record<string, number | string>
): ImportLot => {
  const initialProducts: ImportLot['productos'] = {};
  products.forEach(product => {
    const sizes = getInitialQuantity(product, parseSizes);
    initialProducts[String(product.id)] = {
      quantity: product.subcategoria === 'Anillos'
        ? Object.values(sizes).reduce((total, quantity) => total + quantity, 0)
        : Math.max(0, Number.parseInt(String(product.disponibilidad), 10) || 0),
      sizes
    };
  });
  return {
    id: crypto.randomUUID(),
    nombre: 'Lote 1 (General)',
    envio: 0,
    aduana: 0,
    empaquesMuestrarios: 0,
    porcentajeSugeridoActivo: 50,
    productos: initialProducts
  };
};

const getInitialQuantity = (product: Product, parseSizes: (sizes: Product['tallas']) => Record<string, number | string>) => {
  if (product.subcategoria === 'Anillos') {
    return Object.fromEntries(
      Object.entries(parseSizes(product.tallas)).map(([size, quantity]) => [size, Math.max(0, Number(quantity) || 0)])
    );
  }
  return {};
};

const numberValue = (value: string) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
};

const parseOrderProducts = (value: unknown): OrderProduct[] => {
  let items = value;
  if (typeof items === 'string') {
    try {
      items = JSON.parse(items) as unknown;
    } catch (error) {
      console.error('No se pudieron interpretar productos de un pedido para calcular el inventario disponible.', error);
      return [];
    }
  }
  if (!Array.isArray(items)) return [];
  return items.filter((item): item is OrderProduct => (
    typeof item === 'object'
    && item !== null
    && 'id' in item
    && (typeof item.id === 'string' || typeof item.id === 'number')
  ));
};

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export default function AdminCosting() {
  const { userRole } = useAuth();
  const { productos, parseTallasseguro, setProductos } = useShop();
  const [lots, setLots] = useState<ImportLot[]>([]);
  const [selectedLotId, setSelectedLotId] = useState('');
  const [lotsLoaded, setLotsLoaded] = useState(false);
  const seededLots = useRef(false);
  const localMigrationAttempted = useRef(false);
  const localMigrationPromise = useRef<Promise<ImportLot[]> | null>(null);
  const cloudSaveQueue = useRef(Promise.resolve());
  const [storageError, setStorageError] = useState('');
  const [isCreatingLot, setIsCreatingLot] = useState(false);
  const [sales, setSales] = useState<SalesByProduct>({});
  const [salesError, setSalesError] = useState('');
  const [productPriceDrafts, setProductPriceDrafts] = useState<Record<string, string>>({});
  const [priceError, setPriceError] = useState('');
  const [baseCostDrafts, setBaseCostDrafts] = useState<Record<string, string>>({});
  const [quantityDrafts, setQuantityDrafts] = useState<Record<string, Record<string, string>>>({});
  const [isEditingBaseCosts, setIsEditingBaseCosts] = useState(false);
  const [savingBaseCosts, setSavingBaseCosts] = useState(false);
  const [baseCostError, setBaseCostError] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('Todas');
  const [sortByCategory, setSortByCategory] = useState(false);
  const [productToRemove, setProductToRemove] = useState<Product | null>(null);
  const [removePassword, setRemovePassword] = useState('');
  const [removePasswordError, setRemovePasswordError] = useState('');

  const activeLot = lots.find(lot => lot.id === selectedLotId) ?? lots[0];
  const productById = useMemo(() => new Map(productos.map(product => [String(product.id), product])), [productos]);

  useEffect(() => {
    let active = true;
    const loadLots = async () => {
      try {
        let nextLots = await fetchImportLots();
        if (nextLots.length === 0) {
          if (!localMigrationAttempted.current) {
            localMigrationAttempted.current = true;
            localMigrationPromise.current = (async () => {
              const stored = readStoredLots();
              if (stored.error) {
                if (active) setStorageError(stored.error);
                return [];
              }
              if (stored.lots.length === 0) {
                localStorage.removeItem(STORAGE_KEY);
                return [];
              }
              const migratedLots = stored.lots.map(lot => ({
                ...lot,
                id: UUID_PATTERN.test(lot.id) ? lot.id : crypto.randomUUID()
              }));
              await saveImportLots(migratedLots);
              localStorage.removeItem(STORAGE_KEY);
              return migratedLots;
            })();
          }
          nextLots = localMigrationPromise.current
            ? await localMigrationPromise.current
            : await fetchImportLots();
        }
        if (!active) return;
        setLots(nextLots);
        setSelectedLotId(nextLots[0]?.id ?? '');
        seededLots.current = nextLots.length > 0;
        setLotsLoaded(true);
      } catch (error) {
        const message = getErrorMessage(error);
        console.error('No se pudieron cargar o migrar los lotes desde Supabase.', message, error);
        if (active) setStorageError(message);
      }
    };

    void loadLots();
    const channel = supabase
      .channel('admin-costing-import-lots')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'import_lotes' }, () => {
        void fetchImportLots().then(nextLots => {
          if (!active) return;
          setLots(nextLots);
          setSelectedLotId(current => nextLots.some(lot => lot.id === current) ? current : (nextLots[0]?.id ?? ''));
          if (nextLots.length > 0) seededLots.current = true;
        }).catch(error => {
          const message = getErrorMessage(error);
          console.error('No se pudieron actualizar los lotes desde Supabase.', message, error);
          if (active) setStorageError(message);
        });
      })
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    if (!lotsLoaded || seededLots.current || lots.length > 0 || productos.length === 0) return;
    const initialLot = createInitialLot(productos, parseTallasseguro);
    seededLots.current = true;
    setLots([initialLot]);
    setSelectedLotId(initialLot.id);
  }, [lotsLoaded, lots.length, parseTallasseguro, productos]);

  useEffect(() => {
    if (!lotsLoaded || lots.length === 0) return;
    let active = true;
    cloudSaveQueue.current = cloudSaveQueue.current.then(async () => {
      try {
        await saveImportLots(lots);
        if (active) setStorageError('');
      } catch (error) {
        const message = getErrorMessage(error);
        console.error('No se pudieron guardar los lotes de costeo en Supabase.', message, error);
        if (active) setStorageError(message);
      }
    });
    return () => { active = false; };
  }, [lots, lotsLoaded]);

  useEffect(() => {
    let active = true;
    const fetchSales = async () => {
      const [ordersResult, manualSalesResult] = await Promise.all([
        supabase.from('pedidos').select('estado, productos'),
        supabase.from('ventas_manuales').select('producto_id, talla, cantidad')
      ]);
      if (!active) return;

      const nextSales: SalesByProduct = {};
      const addSale = (id: string | number | null, quantity: number, size = 'N/A') => {
        if (id === null || !Number.isFinite(quantity) || quantity <= 0) return;
        const key = String(id);
        const productSales = nextSales[key] ?? { total: 0, sizes: {} };
        productSales.total += quantity;
        if (size !== 'N/A') productSales.sizes[size] = (productSales.sizes[size] || 0) + quantity;
        nextSales[key] = productSales;
      };

      if (ordersResult.error) {
        console.error('No se pudieron cargar los pedidos para calcular inventario disponible.', ordersResult.error);
      } else {
        (ordersResult.data || []).filter(order => order.estado === 'Completado').forEach(order => {
          parseOrderProducts(order.productos).forEach(item => {
            addSale(item.id, Math.max(1, Number.parseInt(String(item.cantidad ?? 1), 10) || 1), item.tallaSeleccionada || 'N/A');
          });
        });
      }

      if (manualSalesResult.error) {
        console.error('No se pudieron cargar las ventas manuales para calcular inventario disponible.', manualSalesResult.error);
        setSalesError('No se pudieron cargar las ventas manuales. Las existencias disponibles podrían estar incompletas.');
      } else {
        (manualSalesResult.data || []).forEach((sale: ManualSale) => addSale(sale.producto_id, Number(sale.cantidad), sale.talla));
        setSalesError(ordersResult.error
          ? 'No se pudieron cargar los pedidos completados. Las existencias disponibles podrían estar incompletas.'
          : '');
      }
      setSales(nextSales);
    };
    const channel = supabase
      .channel('admin-costing-sales')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pedidos' }, () => { void fetchSales(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ventas_manuales' }, () => { void fetchSales(); })
      .subscribe();

    void fetchSales();
    window.addEventListener('antares-manual-sale-recorded', fetchSales);
    window.addEventListener('focus', fetchSales);
    return () => {
      active = false;
      window.removeEventListener('antares-manual-sale-recorded', fetchSales);
      window.removeEventListener('focus', fetchSales);
      void supabase.removeChannel(channel);
    };
  }, []);

  const updateActiveLot = useCallback((update: (lot: ImportLot) => ImportLot) => {
    setStorageError('');
    setLots(current => current.map(lot => lot.id === (activeLot?.id ?? selectedLotId) ? update(lot) : lot));
  }, [activeLot?.id, selectedLotId]);

  const lotProducts = useMemo(() => {
    if (!activeLot) return [];
    return Object.entries(activeLot.productos).flatMap(([id, inventory]) => {
      const product = productById.get(id);
      return product ? [{ product, inventory, sales: sales[id] ?? { total: 0, sizes: {} } }] : [];
    });
  }, [activeLot, productById, sales]);

  const totals = useMemo(() => {
    const purchasedRows = lotProducts.map(item => ({
      ...item,
      ...getCantidadComprada(
        item.product,
        item.inventory,
        item.sales,
        quantityDrafts[String(item.product.id)],
        parseTallasseguro
      )
    }));
    const units = purchasedRows.reduce((total, item) => total + item.cantidadComprada, 0);
    const baseCost = purchasedRows.reduce(
      (total, item) => total + Math.max(0, Number(item.product.costo_base) || 0) * item.cantidadComprada,
      0
    );
    const extraCosts = (activeLot?.envio || 0) + (activeLot?.aduana || 0);
    const freightFactor = baseCost > 0 ? extraCosts / baseCost : 0;
    const packagingPerUnit = units > 0 ? (activeLot?.empaquesMuestrarios || 0) / units : 0;
    const rows = purchasedRows.map(item => {
      const baseUnit = Math.max(0, Number(item.product.costo_base) || 0);
      const realUnit = baseUnit + baseUnit * freightFactor + packagingPerUnit;
      const realTotal = realUnit * item.cantidadComprada;
      const suggestedUnit = realUnit * (1 + (activeLot?.porcentajeSugeridoActivo || 0) / 100);
      const savedPrice = Number(item.product.precio) || 0;
      const draftPrice = productPriceDrafts[String(item.product.id)];
      const parsedDraftPrice = draftPrice === undefined ? savedPrice : Number(draftPrice);
      const price = Math.max(0, Number.isFinite(parsedDraftPrice) ? parsedDraftPrice : 0);
      return {
        ...item,
        baseUnit,
        baseTotal: baseUnit * item.cantidadComprada,
        realUnit,
        realTotal,
        suggestedUnit,
        suggestedTotal: suggestedUnit * item.cantidadComprada,
        price,
        priceTotal: price * item.cantidadComprada,
        gainPercent: realUnit > 0 ? ((price - realUnit) / realUnit) * 100 : 0
      };
    });
    const suggestedTotal = rows.reduce((total, row) => total + row.suggestedTotal, 0);
    const priceTotal = rows.reduce((total, row) => total + row.priceTotal, 0);
    const totalCost = baseCost + (activeLot?.envio || 0) + (activeLot?.empaquesMuestrarios || 0) + (activeLot?.aduana || 0);
    return {
      units, baseCost, extraCosts, freightFactor, packagingPerUnit, rows, suggestedTotal, priceTotal, totalCost,
      totalGain: priceTotal - totalCost,
      gainPercent: totalCost > 0 ? ((priceTotal - totalCost) / totalCost) * 100 : 0
    };
  }, [activeLot, lotProducts, parseTallasseguro, productPriceDrafts, quantityDrafts]);

  const categoryQuantities = useMemo(() => {
    const counts = new Map<string, number>(CATEGORIES.map(category => [category, 0]));
    let other = 0;
    totals.rows.forEach(row => {
      const matched = getAccessoryCategory(row.product);
      if (matched) counts.set(matched, (counts.get(matched) || 0) + row.cantidadComprada);
      else other += row.cantidadComprada;
    });
    return { counts, other };
  }, [totals.rows]);

  const visibleRows = useMemo(() => {
    const rows = totals.rows.filter(row => categoryFilter === 'Todas'
      || normalizeCategory(getProductCategory(row.product)) === normalizeCategory(categoryFilter));
    if (sortByCategory) {
      rows.sort((a, b) => {
        const aRank = CATEGORY_ORDER.findIndex(category => normalizeCategory(category) === normalizeCategory(getProductCategory(a.product)));
        const bRank = CATEGORY_ORDER.findIndex(category => normalizeCategory(category) === normalizeCategory(getProductCategory(b.product)));
        return (aRank < 0 ? CATEGORY_ORDER.length : aRank) - (bRank < 0 ? CATEGORY_ORDER.length : bRank);
      });
    }
    return rows;
  }, [categoryFilter, sortByCategory, totals.rows]);

  const availableProducts = useMemo(() => {
    if (!activeLot) return [];
    const products = productos.filter(product => !activeLot.productos[String(product.id)])
      .filter(product => categoryFilter === 'Todas'
        || normalizeCategory(getProductCategory(product)) === normalizeCategory(categoryFilter));
    if (sortByCategory) {
      products.sort((a, b) => {
        const aRank = CATEGORY_ORDER.findIndex(category => normalizeCategory(category) === normalizeCategory(getProductCategory(a)));
        const bRank = CATEGORY_ORDER.findIndex(category => normalizeCategory(category) === normalizeCategory(getProductCategory(b)));
        return (aRank < 0 ? CATEGORY_ORDER.length : aRank) - (bRank < 0 ? CATEGORY_ORDER.length : bRank);
      });
    }
    return products;
  }, [activeLot, categoryFilter, productos, sortByCategory]);

  const createLot = async () => {
    const nextNumber = lots.length + 1;
    const newLot: ImportLot = {
      id: crypto.randomUUID(),
      nombre: `Lote ${nextNumber}`,
      envio: 0,
      aduana: 0,
      empaquesMuestrarios: 0,
      porcentajeSugeridoActivo: 50,
      productos: {}
    };
    setStorageError('');
    setIsCreatingLot(true);
    try {
      await saveImportLots([newLot]);
      setLots(current => [...current, newLot]);
      setSelectedLotId(newLot.id);
      seededLots.current = true;
    } catch (error) {
      const message = getErrorMessage(error);
      console.error('No se pudo crear el lote en Supabase.', message, error);
      setStorageError(message);
    } finally {
      setIsCreatingLot(false);
    }
  };

  const addProductToLot = async (product: Product) => {
    if (!activeLot || activeLot.productos[String(product.id)]) return;
    const sizes = getInitialQuantity(product, parseTallasseguro);
    const updatedLot: ImportLot = {
      ...activeLot,
      productos: {
        ...activeLot.productos,
        [String(product.id)]: {
          quantity: product.subcategoria === 'Anillos'
            ? Object.values(sizes).reduce((total, quantity) => total + quantity, 0)
            : Math.max(0, Number.parseInt(String(product.disponibilidad), 10) || 0),
          sizes
        }
      }
    };
    setStorageError('');
    try {
      await saveImportLots([updatedLot]);
      setLots(current => current.map(lot => lot.id === updatedLot.id ? updatedLot : lot));
    } catch (error) {
      const message = getErrorMessage(error);
      console.error(`No se pudo asignar ${product.titulo} al lote en Supabase.`, message, error);
      setStorageError(message);
    }
  };

  const removeProductFromLot = (productId: string) => {
    updateActiveLot(lot => {
      const nextProducts = { ...lot.productos };
      delete nextProducts[productId];
      return { ...lot, productos: nextProducts };
    });
  };

  const confirmRemoveProduct = () => {
    if (removePassword !== '0211') {
      setRemovePasswordError('Contraseña incorrecta');
      return;
    }
    if (productToRemove) removeProductFromLot(String(productToRemove.id));
    setProductToRemove(null);
    setRemovePassword('');
    setRemovePasswordError('');
  };

  const closeRemoveModal = () => {
    setProductToRemove(null);
    setRemovePassword('');
    setRemovePasswordError('');
  };

  const savePrice = async (product: Product, value: string) => {
    const price = Number(value);
    if (!Number.isFinite(price) || price < 0) {
      setPriceError(`El PVP de "${product.titulo}" debe ser un número igual o mayor que cero.`);
      return;
    }
    setPriceError('');
    const { error } = await supabase.from('productos').update({ precio: price }).eq('id', product.id).select('id').single();
    if (error) {
      console.error(`No se pudo actualizar el PVP de ${product.titulo}.`, error);
      setPriceError(`No se pudo guardar el PVP de "${product.titulo}" en Supabase.`);
      return;
    }
    setProductos(current => current.map(item => item.id === product.id ? { ...item, precio: price } : item));
    setProductPriceDrafts(current => {
      const next = { ...current };
      delete next[String(product.id)];
      return next;
    });
  };

  const saveQuantityDrafts = () => {
    if (!activeLot || Object.keys(quantityDrafts).length === 0) return;
    updateActiveLot(lot => {
      const nextProducts = { ...lot.productos };
      Object.entries(quantityDrafts).forEach(([productId, drafts]) => {
        const existing = nextProducts[productId];
        const product = productById.get(productId);
        if (!existing || !product) return;

        if (isRingProduct(product)) {
          const sizes = { ...existing.sizes };
          const manualSizes = { ...existing.manualSizes };
          Object.entries(drafts).forEach(([size, value]) => {
            if (!TALLAS_ANILLOS.includes(size)) return;
            sizes[size] = inventoryValue(value);
            manualSizes[size] = true;
          });
          nextProducts[productId] = { ...existing, sizes, manualSizes };
        } else if (drafts.__total__ !== undefined) {
          nextProducts[productId] = {
            ...existing,
            quantity: inventoryValue(drafts.__total__),
            manualQuantity: true
          };
        }
      });
      return { ...lot, productos: nextProducts };
    });
    setQuantityDrafts({});
  };

  const saveBaseCosts = async () => {
    saveQuantityDrafts();
    const changedRows = totals.rows.filter(row => {
      const draft = baseCostDrafts[String(row.product.id)];
      return draft !== undefined && Number(draft) !== row.baseUnit;
    });
    const invalidRow = changedRows.find(row => {
      const value = Number(baseCostDrafts[String(row.product.id)]);
      return !Number.isFinite(value) || value < 0;
    });
    if (invalidRow) {
      setBaseCostError(`El costo base de "${invalidRow.product.titulo}" debe ser un número igual o mayor que cero.`);
      return;
    }
    if (changedRows.length === 0) {
      setIsEditingBaseCosts(false);
      setBaseCostError('');
      return;
    }

    const baseCostTotal = totals.rows.reduce((total, row) => {
      const draft = baseCostDrafts[String(row.product.id)];
      const baseUnit = draft === undefined ? row.baseUnit : Number(draft);
      return total + baseUnit * row.cantidadComprada;
    }, 0);
    const freightFactor = baseCostTotal > 0
      ? ((activeLot?.envio || 0) + (activeLot?.aduana || 0)) / baseCostTotal
      : 0;
    const packagingPerUnit = totals.units > 0
      ? (activeLot?.empaquesMuestrarios || 0) / totals.units
      : 0;

    setSavingBaseCosts(true);
    setBaseCostError('');
    try {
      const results = await Promise.all(changedRows.map(async row => {
        const baseUnit = Number(baseCostDrafts[String(row.product.id)]);
        const costoRealUnitario = baseUnit + baseUnit * freightFactor + packagingPerUnit;
        const { data, error } = await supabase
          .from('productos')
          .update({ costo_base: baseUnit, costo: costoRealUnitario })
          .eq('id', row.product.id)
          .select('*')
          .single();
        return { row, data, error };
      }));
      const saved = results.filter(result => !result.error && result.data);
      const failed = results.filter(result => result.error || !result.data);

      if (saved.length) {
        setProductos(current => current.map(product => {
          const result = saved.find(item => item.row.product.id === product.id);
          return result?.data ? result.data : product;
        }));
      }

      if (failed.length) {
        failed.forEach(result => {
          if (result.error) console.error(`No se pudo sincronizar el costo de ${result.row.product.titulo}.`, result.error);
        });
        setBaseCostError(`Se sincronizaron ${saved.length} de ${changedRows.length} productos. Revisa los costos pendientes e intenta de nuevo.`);
        return;
      }

      setIsEditingBaseCosts(false);
      setBaseCostDrafts({});
    } catch (error) {
      console.error('No se pudieron sincronizar los costos base.', error);
      setBaseCostError(`No se pudieron sincronizar los costos base: ${error instanceof Error ? error.message : 'error inesperado'}`);
    } finally {
      setSavingBaseCosts(false);
    }
  };

  const cancelBaseCostEditing = () => {
    setIsEditingBaseCosts(false);
    setBaseCostDrafts({});
    setQuantityDrafts({});
    setBaseCostError('');
  };

  if (userRole !== 'admin') return null;

  const panelClass = 'glass-panel inventory-glass-panel rounded-sm';
  const inputClass = 'w-full border border-white/15 bg-black/50 px-3 py-2 text-sm text-white outline-none focus:border-white/40';
  const tableCellClass = 'border-b border-white/10 px-2 py-3 align-middle text-center text-sm text-white/85';

  return (
    <section className="w-full max-w-[1800px] pb-16 text-white">
      <header className="mb-6">
        <p className="text-[10px] uppercase tracking-[0.3em] text-white/50">Administración</p>
        <h1 className="mt-2 text-xl font-semibold tracking-[0.16em] sm:text-2xl">COSTEO / IMPORTACIONES</h1>
      </header>

      <div className={`${panelClass} mb-6 p-4 md:p-6`}>
        <div className="grid gap-5 xl:grid-cols-4">
          <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
            <label className="min-w-[160px] flex-1 text-[10px] uppercase tracking-[0.16em] text-white/65">
              Lote de importación
              <select
                className={`${inputClass} mt-2 min-w-[160px]`}
                value={activeLot?.id ?? ''}
                onChange={event => setSelectedLotId(event.target.value)}
                aria-label="Seleccionar lote de importación"
              >
                {lots.map(lot => <option key={lot.id} value={lot.id} className="bg-black">{lot.nombre}</option>)}
              </select>
            </label>
            <button type="button" disabled={isCreatingLot} onClick={() => void createLot()} className="w-full shrink-0 border border-white/25 px-3 py-[11px] text-[10px] uppercase tracking-wider text-white transition-colors hover:bg-white/10 disabled:opacity-50 sm:w-auto">
              {isCreatingLot ? 'Guardando...' : '+ Nuevo Lote'}
            </button>
          </div>
          {([
            ['envio', 'Envío ($)'],
            ['aduana', 'Aduana ($)'],
            ['empaquesMuestrarios', 'Muestrarios y Empaques ($)']
          ] as const).map(([field, label]) => (
            <label key={field} className="text-[10px] uppercase tracking-[0.16em] text-white/65">
              {label}
              <input
                type="number"
                min="0"
                step="0.01"
                className={`${inputClass} mt-2`}
                value={activeLot?.[field] ?? 0}
                onChange={event => updateActiveLot(lot => ({ ...lot, [field]: numberValue(event.target.value) }))}
              />
            </label>
          ))}
        </div>

        {activeLot && (
          <div className="mt-5 grid gap-4 border-t border-white/10 pt-4 sm:grid-cols-2 xl:grid-cols-4">
            <label className="text-[10px] uppercase tracking-[0.16em] text-white/65">
              Nombre del lote
              <input className={`${inputClass} mt-2`} value={activeLot.nombre} onChange={event => updateActiveLot(lot => ({ ...lot, nombre: event.target.value }))} />
            </label>
            <div className="inventory-metric-panel rounded-sm p-3">
              <p className="text-[10px] uppercase tracking-wider text-white/55">Total Costos Adicionales</p>
              <p className="mt-1 text-lg tabular-nums">{currency.format(totals.extraCosts + activeLot.empaquesMuestrarios)}</p>
            </div>
            <div className="inventory-metric-panel rounded-sm p-3">
              <p className="text-[10px] uppercase tracking-wider text-white/55">Recargo Envío / Aduana</p>
              <p className="mt-1 text-lg tabular-nums">{(totals.freightFactor * 100).toFixed(2)}%</p>
            </div>
            <div className="inventory-metric-panel rounded-sm p-3">
              <p className="text-[10px] uppercase tracking-wider text-white/55">Recargo Empaque</p>
              <p className="mt-1 text-lg tabular-nums">{currency.format(totals.packagingPerUnit)} / u</p>
            </div>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
          <span className="mr-2 text-[10px] uppercase tracking-[0.16em] text-white/65">Sugerencia de Precio</span>
          {MARGINS.map(margin => (
            <button
              key={margin}
              type="button"
              aria-pressed={activeLot?.porcentajeSugeridoActivo === margin}
              onClick={() => updateActiveLot(lot => ({ ...lot, porcentajeSugeridoActivo: margin }))}
              className={`min-w-14 border px-3 py-2 text-xs tabular-nums transition-colors ${activeLot?.porcentajeSugeridoActivo === margin ? 'border-white bg-white text-black' : 'border-white/20 text-white/75 hover:bg-white/10'}`}
            >
              {margin}%
            </button>
          ))}
        </div>
      </div>

      {(storageError || salesError || priceError || baseCostError) && (
        <div role="alert" className="mb-4 border border-amber-300/30 bg-amber-950/30 px-4 py-3 text-xs text-amber-100">
          {storageError || salesError || priceError || baseCostError}
        </div>
      )}
      <div className={`${panelClass} mb-6 overflow-hidden`}>
        <div className="-mx-1 w-full overflow-x-auto px-1 touch-pan-x">
          <div className="flex flex-wrap justify-end gap-2 border-b border-white/10 px-3 py-3">
            {isEditingBaseCosts ? (
              <>
                <button
                  type="button"
                  disabled={savingBaseCosts}
                  onClick={() => void saveBaseCosts()}
                  className="border border-white/30 bg-white/10 px-3 py-2 text-[10px] uppercase tracking-wider text-white hover:bg-white/15 disabled:opacity-50"
                >
                  {savingBaseCosts ? 'Guardando...' : 'GUARDAR Y SINCRONIZAR TODO'}
                </button>
                <button
                  type="button"
                  disabled={savingBaseCosts}
                  onClick={cancelBaseCostEditing}
                  className="border border-white/15 px-3 py-2 text-[10px] uppercase tracking-wider text-white/65 hover:bg-white/10 disabled:opacity-50"
                >
                  Cancelar
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setBaseCostDrafts(Object.fromEntries(totals.rows.map(row => [String(row.product.id), String(row.baseUnit)])));
                  setQuantityDrafts({});
                  setBaseCostError('');
                  setIsEditingBaseCosts(true);
                }}
                className="border border-white/20 px-3 py-2 text-[10px] uppercase tracking-wider text-white/75 hover:bg-white/10"
              >
                EDITAR COSTOS / CANTIDADES
              </button>
            )}
          </div>
          <table className="w-full min-w-[1180px] table-fixed border-collapse">
            <colgroup>
              <col className="w-[20%]" /><col className="w-[23%]" /><col className="w-[10%]" />
              <col className="w-[13%]" /><col className="w-[13%]" /><col className="w-[12%]" /><col className="w-[9%]" />
            </colgroup>
            <thead className="border-b border-white/20 bg-white/[0.035]">
              <tr className="text-[12px] uppercase tracking-wide text-white/75">
                <th className="px-3 py-4 text-left">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>Pieza</span>
                    <select
                      aria-label="Filtrar por categoría"
                      className="max-w-[100px] border border-white/15 bg-black/70 px-1.5 py-1 text-[10px] normal-case tracking-normal text-white outline-none focus:border-white/40"
                      value={categoryFilter}
                      onChange={event => setCategoryFilter(event.target.value)}
                    >
                      <option value="Todas">Todas</option>
                      <option value="Anillos">Anillos</option>
                      <option value="Aretes">Aretes</option>
                      <option value="Pulseras">Pulseras</option>
                      <option value="Collares">Collares</option>
                      <option value="Piercings">Piercings</option>
                    </select>
                    <button
                      type="button"
                      aria-pressed={sortByCategory}
                      onClick={() => setSortByCategory(current => !current)}
                      className="whitespace-nowrap border border-white/15 px-1.5 py-1 text-[9px] normal-case tracking-normal text-white/65 hover:bg-white/10"
                    >
                      {sortByCategory ? 'Orden: Categoría' : 'Orden: Normal'}
                    </button>
                  </div>
                </th>
                <th className="px-2 py-4 text-center">Cantidad / Inventario</th>
                <th className="px-2 py-4 text-center">Costo Base</th>
                <th className="px-2 py-4 text-center">Costo Real (c/ adic.)</th>
                <th className="px-2 py-4 text-center">Sugerencia ({activeLot?.porcentajeSugeridoActivo ?? 50}%)</th>
                <th className="px-2 py-4 text-center">PVP</th>
                <th className="px-2 py-4 text-center">Ganancia %</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map(row => {
                const productId = String(row.product.id);
                const gainColor = row.gainPercent >= 100 ? 'text-emerald-300' : row.gainPercent >= 50 ? 'text-amber-300' : 'text-red-300';
                return (
                  <tr key={productId} className="transition-colors hover:bg-white/[0.025]">
                    <td className={`${tableCellClass} text-left`}>
                      <div className="flex items-center gap-3">
                        {row.product.imagen_url && <img src={optimizeCloudinaryUrl(row.product.imagen_url, 80)} alt="" className="h-12 w-12 shrink-0 object-cover" loading="lazy" />}
                        <div className="min-w-0">
                          <p className="line-clamp-2 font-medium text-white">{row.product.titulo}</p>
                          <p className="mt-1 text-[10px] text-white/45">{row.product.subcategoria || row.product.categoria}</p>
                          <button type="button" onClick={() => {
                            setProductToRemove(row.product);
                            setRemovePassword('');
                            setRemovePasswordError('');
                          }} className="mt-1 text-[9px] uppercase tracking-wider text-white/40 underline underline-offset-2 hover:text-white/80">
                            Quitar del lote
                          </button>
                        </div>
                      </div>
                    </td>
                    <td className={tableCellClass}>
                      {isRingProduct(row.product) ? (
                        <div className="mx-auto max-w-[260px]">
                          <div
                            style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px', textAlign: 'center', alignItems: 'center' }}
                            className="border-b border-white/15 pb-1 text-[10px] uppercase tracking-wide text-white/45"
                          >
                            <span>TALLA</span><span>COMPRADO</span><span>DISP.</span>
                          </div>
                          {TALLAS_ANILLOS.map(size => {
                            const sold = row.sales.sizes[size] || 0;
                              const purchased = row.purchasedSizes[size] ?? 0;
                            const draft = quantityDrafts[productId]?.[size];
                            return (
                            <div
                              key={size}
                              style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px', textAlign: 'center', alignItems: 'center' }}
                              className="border-b border-white/5 py-0.5 text-xs tabular-nums"
                            >
                              <span>{size}</span>
                              {isEditingBaseCosts ? (
                                <input
                                  type="number"
                                  min="0"
                                  step="1"
                                  aria-label={`Cantidad comprada de ${row.product.titulo}, talla ${size}`}
                                  className="w-full border border-white/15 bg-black/50 px-1 py-1 text-center text-xs text-white outline-none focus:border-white/40"
                                  value={draft ?? purchased}
                                  onChange={event => setQuantityDrafts(current => ({
                                    ...current,
                                    [productId]: { ...current[productId], [size]: event.target.value }
                                  }))}
                                />
                              ) : (
                                <span>{purchased}</span>
                              )}
                              <span className="text-white/55">{Math.max(0, purchased - sold)}</span>
                            </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="mx-auto grid max-w-[170px] grid-cols-2 items-center text-center">
                          <span className="border-b border-white/15 pb-1 text-[10px] uppercase text-white/45">COMPRADO</span>
                          <span className="border-b border-white/15 pb-1 text-[10px] uppercase text-white/45">Disp.</span>
                          {(() => {
                            const purchased = row.purchasedQuantity;
                            const draft = quantityDrafts[productId]?.__total__;
                            return (
                              <>
                                {isEditingBaseCosts ? (
                                  <input
                                    type="number"
                                    min="0"
                                    step="1"
                                    aria-label={`Cantidad comprada de ${row.product.titulo}`}
                                    className="w-full border border-white/15 bg-black/50 px-1 py-1 text-center text-sm text-white outline-none focus:border-white/40"
                                    value={draft ?? purchased}
                                    onChange={event => setQuantityDrafts(current => ({
                                      ...current,
                                      [productId]: { ...current[productId], __total__: event.target.value }
                                    }))}
                                  />
                                ) : (
                                  <span className="py-1 text-sm tabular-nums">{purchased}</span>
                                )}
                                <span className="py-1 text-sm tabular-nums text-white/55">{Math.max(0, purchased - row.sales.total)}</span>
                              </>
                            );
                          })()}
                        </div>
                      )}
                    </td>
                    <td className={tableCellClass}>
                      {isEditingBaseCosts ? (
                        <>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            aria-label={`Costo base de ${row.product.titulo}`}
                            className={inputClass}
                            value={baseCostDrafts[productId] ?? row.baseUnit}
                            onChange={event => setBaseCostDrafts(current => ({ ...current, [productId]: event.target.value }))}
                          />
                          <p className="mt-1 text-xs tabular-nums text-white/45">
                            {currency.format((Number(baseCostDrafts[productId] ?? row.baseUnit) || 0) * row.cantidadComprada)}
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="tabular-nums">{currency.format(row.baseUnit)}</p>
                          <p className="mt-1 text-xs tabular-nums text-white/45">{currency.format(row.baseTotal)}</p>
                        </>
                      )}
                    </td>
                    <td className={tableCellClass}>
                      <p className="tabular-nums">{currency.format(row.realUnit)}</p>
                      <p className="mt-1 text-xs tabular-nums text-white/45">{currency.format(row.realTotal)}</p>
                    </td>
                    <td className={tableCellClass}>
                      <p className="tabular-nums">{currency.format(row.suggestedUnit)}</p>
                      <p className="mt-1 text-xs tabular-nums text-white/45">{currency.format(row.suggestedTotal)}</p>
                    </td>
                    <td className={tableCellClass}>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        aria-label={`PVP de ${row.product.titulo}`}
                        className="w-full border border-white/15 bg-black/50 px-2 py-1.5 text-center text-sm text-white outline-none focus:border-white/40"
                        value={productPriceDrafts[productId] ?? row.product.precio}
                        onChange={event => setProductPriceDrafts(current => ({ ...current, [productId]: event.target.value }))}
                        onBlur={event => {
                          const draft = productPriceDrafts[productId];
                          if (draft !== undefined) void savePrice(row.product, event.currentTarget.value);
                        }}
                        onKeyDown={event => {
                          if (event.key === 'Enter') event.currentTarget.blur();
                        }}
                      />
                      <p className="mt-1 text-xs tabular-nums text-white/45">{currency.format(row.priceTotal)}</p>
                    </td>
                    <td className={`${tableCellClass} font-semibold tabular-nums ${gainColor}`}>{row.gainPercent.toFixed(1)}%</td>
                  </tr>
                );
              })}
              {availableProducts.map(product => (
                <tr key={String(product.id)} className="hidden border-b border-white/5 text-white/45 md:table-row">
                  <td className="px-3 py-3 text-left">
                    <div className="flex items-center gap-3">
                      {product.imagen_url && <img src={optimizeCloudinaryUrl(product.imagen_url, 80)} alt="" className="h-10 w-10 shrink-0 object-cover" loading="lazy" />}
                      <div className="min-w-0">
                        <p className="text-sm">{product.titulo}</p>
                        <p className="mt-1 text-[10px]">{product.subcategoria || product.categoria}</p>
                      </div>
                    </div>
                  </td>
                  <td colSpan={6} className="px-2 py-3 text-center">
                    <button type="button" onClick={() => addProductToLot(product)} className="border border-white/20 px-3 py-1.5 text-[10px] uppercase tracking-wider text-white/75 hover:bg-white/10">
                      Asignar al lote
                    </button>
                  </td>
                </tr>
              ))}
              {totals.rows.length === 0 && productos.length === 0 && (
                <tr><td colSpan={7} className="px-4 py-12 text-center text-sm text-white/50">Cargando productos del catálogo...</td></tr>
              )}
              {activeLot && totals.rows.length === 0 && availableProducts.length > 0 && (
                <tr><td colSpan={7} className="px-4 py-10 text-center text-sm text-white/50">Asigna productos a este lote para comenzar el costeo.</td></tr>
              )}
              {activeLot && productos.length > 0 && visibleRows.length === 0 && availableProducts.length === 0 && (
                <tr><td colSpan={7} className="px-4 py-10 text-center text-sm text-white/50">No hay piezas en esta categoría.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {availableProducts.length > 0 && (
          <div className="space-y-3 border-t border-white/10 p-3 md:hidden">
            {availableProducts.map(product => (
              <div key={String(product.id)} className="flex flex-col gap-3 border-b border-white/5 pb-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  {product.imagen_url && <img src={optimizeCloudinaryUrl(product.imagen_url, 80)} alt="" className="h-12 w-12 shrink-0 object-cover" loading="lazy" />}
                  <div className="min-w-0">
                    <p className="truncate text-sm text-white/80">{product.titulo}</p>
                    <p className="mt-1 text-[10px] text-white/45">{product.subcategoria || product.categoria}</p>
                  </div>
                </div>
                <button type="button" onClick={() => addProductToLot(product)} className="w-full border border-white/20 px-3 py-2 text-[10px] uppercase tracking-wider text-white/75 hover:bg-white/10 sm:w-auto">
                  Asignar al lote
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {productToRemove && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="presentation">
          <form
            className={`${panelClass} max-h-[90dvh] w-[94vw] max-w-sm overflow-y-auto p-5`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="remove-product-title"
            onSubmit={event => {
              event.preventDefault();
              confirmRemoveProduct();
            }}
          >
            <h2 id="remove-product-title" className="mb-2 text-sm font-semibold uppercase tracking-wider text-white">
              Quitar pieza del lote
            </h2>
            <p className="mb-4 text-sm text-white/65">{productToRemove.titulo}</p>
            <label htmlFor="remove-product-password" className="mb-1 block text-xs text-white/65">Ingresa la contraseña</label>
            <input
              id="remove-product-password"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              className={inputClass}
              value={removePassword}
              onChange={event => {
                setRemovePassword(event.target.value);
                setRemovePasswordError('');
              }}
            />
            {removePasswordError && <p role="alert" className="mt-2 text-xs text-red-300">{removePasswordError}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={closeRemoveModal} className="border border-white/20 px-3 py-2 text-xs text-white/70 hover:bg-white/10">
                Cancelar
              </button>
              <button type="submit" className="border border-white/30 bg-white/10 px-3 py-2 text-xs text-white hover:bg-white/15">
                Confirmar
              </button>
            </div>
          </form>
        </div>
      )}

      {activeLot && (
        <div className={`${panelClass} p-4 md:p-6`}>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-[0.16em] text-white/85">Resumen del lote: {activeLot.nombre}</h2>
          <div className="grid gap-6 lg:grid-cols-3">
            <section>
              <h3 className="mb-2 border-b border-white/15 pb-2 text-[11px] uppercase tracking-wider text-white/55">Cantidad por categoría</h3>
              <dl className="space-y-2 text-sm">
                {CATEGORIES.map(category => <div key={category} className="flex justify-between gap-4"><dt className="text-white/65">{category}</dt><dd className="tabular-nums">{categoryQuantities.counts.get(category) || 0}</dd></div>)}
                {categoryQuantities.other > 0 && <div className="flex justify-between gap-4"><dt className="text-white/65">Otros</dt><dd className="tabular-nums">{categoryQuantities.other}</dd></div>}
                <div className="flex justify-between gap-4 border-t border-white/15 pt-2 font-semibold"><dt>TOTAL DE ACCESORIOS</dt><dd className="tabular-nums">{totals.units}</dd></div>
              </dl>
            </section>
            <section>
              <h3 className="mb-2 border-b border-white/15 pb-2 text-[11px] uppercase tracking-wider text-white/55">Desglose de costos</h3>
              <dl className="space-y-2 text-sm">
                <div className="flex justify-between gap-4"><dt className="text-white/65">Costo de Productos (Base)</dt><dd className="tabular-nums">{currency.format(totals.baseCost)}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-white/65">Envío</dt><dd className="tabular-nums">{currency.format(activeLot.envio)}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-white/65">Muestrarios y Empaques</dt><dd className="tabular-nums">{currency.format(activeLot.empaquesMuestrarios)}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-white/65">Aduana</dt><dd className="tabular-nums">{currency.format(activeLot.aduana)}</dd></div>
                <div className="flex justify-between gap-4 border-t border-white/15 pt-2 font-semibold"><dt>COSTO TOTAL</dt><dd className="tabular-nums">{currency.format(totals.totalCost)}</dd></div>
              </dl>
            </section>
            <section>
              <h3 className="mb-2 border-b border-white/15 pb-2 text-[11px] uppercase tracking-wider text-white/55">Proyección y rentabilidad</h3>
              <dl className="space-y-2 text-sm">
                <div className="flex justify-between gap-4"><dt className="text-white/65">PRECIO SUGERIDO TOTAL</dt><dd className="tabular-nums">{currency.format(totals.suggestedTotal)}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-white/65">PVP TOTAL</dt><dd className="tabular-nums">{currency.format(totals.priceTotal)}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-white/65">PORCENTAJE TOTAL DE GANANCIA</dt><dd className="tabular-nums">{totals.gainPercent.toFixed(1)}%</dd></div>
                <div className="flex justify-between gap-4 border-t border-white/15 pt-2 font-semibold"><dt>GANANCIA NETA TOTAL</dt><dd className="tabular-nums">{currency.format(totals.totalGain)}</dd></div>
              </dl>
            </section>
          </div>
        </div>
      )}
    </section>
  );
}
