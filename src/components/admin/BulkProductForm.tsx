import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../../services/supabase';
import { uploadToCloudinary } from '../../services/cloudinary';
import { optimizeCloudinaryUrl } from '../../utils/imageOptimization';
import { fetchImportLots, saveImportLots } from '../../utils/importLots';
import type { NuevaPieza, Product } from '../../types';

interface BulkProductFormProps {
  onSaved: (products: Product[]) => void;
}

interface BulkProduct extends NuevaPieza {
  id: string;
  previewUrl: string;
  margen: number;
  linea: string;
  loteImportacionId: string;
}

interface ImportLotOption {
  id: string;
  nombre: string;
}

const catalog: Record<string, string[]> = {
  Atelier: ['Joyería Exclusiva', 'Prêt-à-Porter'],
  Joyería: ['Acero Fino', 'Plata de Ley 925', 'Gemas y Piedras Naturales'],
  Esenciales: ['Básicos de Joyería', 'Básicos de Vestuario'],
  Sartorial: ['Chaquetas', 'Camisetas', 'Buzos', 'Pantalones'],
  Obsequios: ['$5', '$10', '$15', '$20', '$25', '$30', '$35', '$40', '$45', '$50']
};

const jewelrySubcategories = ['Anillos', 'Pulseras', 'Collares', 'Aretes', 'Piercings'];
const ringSizes = ['5', '6', '7', '8', '9', '10', '11', '12'];
const margins = [25, 50, 75, 100, 125, 150];
const detailedLines = new Set(['Acero Fino', 'Plata de Ley 925', 'Gemas y Piedras Naturales', 'Joyería Exclusiva']);

const emptyProduct = (file: File): BulkProduct => ({
  id: `${file.name}-${file.lastModified}-${Math.random()}`,
  previewUrl: URL.createObjectURL(file),
  titulo: file.name.replace(/\.[^/.]+$/, '').replace(/[-_]+/g, ' '),
  categoria: '',
  descripcion: '',
  costo: '',
  costo_base: '',
  precio: '',
  disponibilidad: '',
  subcategoria: '',
  tallas: {},
  color: '',
  imagen: file,
  imagen_url: '',
  margen: 50,
  linea: '',
  porcentaje_inversionista: 0,
  loteImportacionId: ''
});

const registerProductInImportLot = async (lotId: string, product: Product) => {
  const lots = await fetchImportLots();
  const lot = lots.find(item => item.id === lotId);
  if (!lot) throw new Error('El lote seleccionado ya no existe.');

  const productId = String(product.id);
  if (productId in lot.productos) throw new Error('El producto ya está registrado en este lote.');

  const sizes = product.subcategoria === 'Anillos'
    ? Object.fromEntries(ringSizes.map(size => [size, Math.max(0, Number(product.tallas && typeof product.tallas === 'object' ? product.tallas[size] : 0) || 0)]))
    : {};
  const quantity = product.subcategoria === 'Anillos'
    ? Object.values(sizes).reduce((total, sizeQuantity) => total + sizeQuantity, 0)
    : Math.max(0, Number.parseInt(String(product.disponibilidad), 10) || 0);

  await saveImportLots([{
    ...lot,
    productos: {
      ...lot.productos,
      [productId]: { quantity, sizes }
    }
  }]);
};

export default function BulkProductForm({ onSaved }: BulkProductFormProps) {
  const [products, setProducts] = useState<BulkProduct[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewProduct, setPreviewProduct] = useState<BulkProduct | null>(null);
  const [saving, setSaving] = useState(false);
  const [importLots, setImportLots] = useState<ImportLotOption[]>([]);
  const [importLotsError, setImportLotsError] = useState('');
  const selected = products.find(product => product.id === selectedId) || null;
  const selectedIndex = Math.max(0, products.findIndex(product => product.id === selectedId));
  const visibleStart = Math.min(Math.max(0, selectedIndex - 4), Math.max(0, products.length - 9));
  const visibleProducts = products.slice(visibleStart, visibleStart + 9);
  const productsRef = useRef(products);

  useEffect(() => {
    let active = true;
    const refreshImportLots = async () => {
      try {
        const lots = await fetchImportLots();
        if (!active) return;
        setImportLots(lots.map(({ id, nombre }) => ({ id, nombre })));
        setImportLotsError('');
      } catch (error) {
        console.error('No se pudieron cargar los lotes de importación desde Supabase.', error);
        if (active) setImportLotsError('No se pudieron cargar los lotes de importación desde Supabase.');
      }
    };
    void refreshImportLots();
    const channel = supabase
      .channel('bulk-product-import-lots')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'import_lotes' }, () => { void refreshImportLots(); })
      .subscribe();
    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    productsRef.current = products;
  }, [products]);

  useEffect(() => () => {
    productsRef.current.forEach(product => URL.revokeObjectURL(product.previewUrl));
  }, []);

  useEffect(() => {
    if (!previewProduct) return;

    const previousOverflow = document.body.style.overflow;
    const appContainer = document.querySelector<HTMLElement>('#root > div');
    const previousAppOverflowY = appContainer?.style.overflowY;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreviewProduct(null);
    };

    document.body.style.overflow = 'hidden';
    if (appContainer) appContainer.style.overflowY = 'hidden';
    window.addEventListener('keydown', closeOnEscape);

    return () => {
      document.body.style.overflow = previousOverflow;
      if (appContainer && previousAppOverflowY !== undefined) appContainer.style.overflowY = previousAppOverflowY;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [previewProduct]);

  const updateProduct = (id: string, changes: Partial<BulkProduct>) => {
    setProducts(current => current.map(product => product.id === id ? { ...product, ...changes } : product));
  };

  const chooseFiles = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []).slice(0, 800);
    if (!files.length) return;
    const additions = files.map(emptyProduct);
    setProducts(current => [...current, ...additions].slice(0, 800));
    setSelectedId(additions[0].id);
    event.target.value = '';
  };

  const removeProduct = (id: string) => {
    const productToRemove = products.find(product => product.id === id);
    if (productToRemove) URL.revokeObjectURL(productToRemove.previewUrl);
    setProducts(current => {
      const next = current.filter(product => product.id !== id);
      if (selectedId === id) setSelectedId(next[0]?.id || null);
      return next;
    });
  };

  const lineOptions = selected?.categoria ? catalog[selected.categoria] || [] : [];
  const needsDetail = selected?.linea === 'Acero Fino' || selected?.linea === 'Plata de Ley 925' || selected?.linea === 'Gemas y Piedras Naturales' || selected?.linea === 'Joyería Exclusiva';

  const calculatedPrice = selected && Number(selected.costo) > 0 ? Number(selected.costo) * (1 + selected.margen / 100) : 0;

  const setMargin = (margin: number) => {
    if (!selected) return;
    updateProduct(selected.id, { margen: margin, precio: Number(selected.costo) > 0 ? (Number(selected.costo) * (1 + margin / 100)).toFixed(2) : '' });
  };

  const saveProduct = async (product: BulkProduct, publish: boolean) => {
    if (!product.titulo.trim() || !product.categoria || !product.subcategoria || !product.precio) {
      setSelectedId(product.id);
      return alert('Completa título, categoría, subcategoría y precio de esta imagen.');
    }
    const investorPercentage = Number(product.porcentaje_inversionista ?? 0);
    if (!Number.isFinite(investorPercentage) || investorPercentage < 0 || investorPercentage > 100) {
      setSelectedId(product.id);
      return alert('El porcentaje del inversionista debe estar entre 0 y 100.');
    }
    setSaving(true);
    let imageUrl = product.imagen_url;
    if (product.imagen) {
      try {
        imageUrl = await uploadToCloudinary(product.imagen, 'antares/productos');
      } catch (error) {
        setSaving(false);
        return alert(`No se pudo subir ${product.titulo}: ${error instanceof Error ? error.message : 'error desconocido'}`);
      }
    }

    const payload = {
      titulo: product.titulo.trim(),
      descripcion: product.descripcion.trim(),
      costo: Number(product.costo) || 0,
      costo_base: Number(product.costo_base) || 0,
      precio: Number(product.precio),
      porcentaje_inversionista: investorPercentage,
      categoria: product.linea || product.categoria,
      subcategoria: product.subcategoria,
      disponibilidad: product.subcategoria === 'Anillos' ? 'Por talla' : (product.disponibilidad || 'Bajo Pedido'),
      publicado: publish,
      color: product.color.trim(),
      tallas: product.subcategoria === 'Anillos' ? product.tallas : null,
      imagen_url: imageUrl
    };
    const { data, error } = await supabase.from('productos').insert(payload).select().single();
    setSaving(false);
    if (error) return alert(`No se pudo guardar ${product.titulo}: ${error.message}`);
    let lotRegistrationError = '';
    if (product.loteImportacionId) {
      try {
        registerProductInImportLot(product.loteImportacionId, data);
      } catch (registrationError) {
        console.error(`No se pudo agregar ${product.titulo} al lote de importación.`, registrationError);
        lotRegistrationError = registrationError instanceof Error ? registrationError.message : 'Error desconocido';
      }
    }
    onSaved([data]);
    URL.revokeObjectURL(product.previewUrl);
    setProducts(current => current.filter(item => item.id !== product.id));
    setSelectedId(null);
    setPreviewProduct(null);
    alert(lotRegistrationError
      ? `${product.titulo} se guardó, pero no se pudo registrar en el lote: ${lotRegistrationError}`
      : `${product.titulo} se guardó correctamente.`);
  };

  return (
    <div className="glass-panel p-5 md:p-8 mb-12 rounded-[2rem]">
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
        <div>
          <h3 className="text-[10px] md:text-xs tracking-[0.25em] uppercase text-white">Agregar productos</h3>
          <p className="text-[9px] tracking-[0.12em] uppercase text-gray-500 mt-2">Selecciona hasta 800 imágenes y configura cada pieza.</p>
        </div>
        <label className="liquid-button px-7 py-3 text-[9px] font-bold tracking-[0.25em] uppercase cursor-pointer">
          Agregar productos
          <input type="file" accept="image/*" multiple onChange={chooseFiles} className="hidden" />
        </label>
      </div>

      {products.length > 0 && (
        <>
          <div className="bulk-preview-cascade mt-8" aria-label="Previsualización de productos">
            {visibleProducts.map(product => (
              <div key={product.id} role="button" tabIndex={0} onClick={() => setSelectedId(product.id)} onKeyDown={event => { if (event.key === 'Enter') setSelectedId(product.id); }} className={`bulk-preview-item ${selectedId === product.id ? 'is-selected' : 'is-secondary'}`}>
                <img loading="lazy" decoding="async" src={optimizeCloudinaryUrl(product.previewUrl, 200)} alt={product.titulo} className="object-cover bg-neutral-900/40" />
                <span>{product.titulo || "\u00A0"}</span>
                <button type="button" onClick={event => { event.stopPropagation(); removeProduct(product.id); }} className="bulk-preview-remove" aria-label={`Eliminar ${product.titulo}`}>×</button>
              </div>
            ))}
          </div>
          <div className="mt-4 flex items-center justify-center gap-4 text-[9px] uppercase tracking-[0.15em] text-gray-500">
            <button type="button" disabled={selectedIndex === 0} onClick={() => setSelectedId(products[selectedIndex - 1]?.id ?? null)} className="disabled:opacity-30">
              Anterior
            </button>
            <span>{selectedIndex + 1} / {products.length}</span>
            <button type="button" disabled={selectedIndex >= products.length - 1} onClick={() => setSelectedId(products[selectedIndex + 1]?.id ?? null)} className="disabled:opacity-30">
              Siguiente
            </button>
          </div>

          {selected && (
            <div className="bulk-product-editor liquid-form mt-8 animate-fade-in">
              <div className="flex flex-col justify-between gap-3 mb-6 sm:flex-row sm:items-center">
                <h4 className="text-[10px] tracking-[0.25em] uppercase text-white">Configurando: {selected.titulo || "\u00A0"}</h4>
                <span className="text-[9px] tracking-[0.15em] uppercase text-gray-500">{products.indexOf(selected) + 1} / {products.length}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <label className="text-[9px] uppercase tracking-[0.15em] text-gray-500">
                  LOTE DE IMPORTACIÓN
                  <select value={selected.loteImportacionId} onChange={event => updateProduct(selected.id, { loteImportacionId: event.target.value })} className="mt-2 w-full" aria-label="Lote de importación">
                    <option value="">Sin asignar</option>
                    {importLots.map(lot => <option key={lot.id} value={lot.id}>{lot.nombre}</option>)}
                  </select>
                </label>
                <select value={selected.categoria} onChange={event => updateProduct(selected.id, { categoria: event.target.value, linea: '', subcategoria: '' })}>
                  <option value="">SELECCIONA ATELIER, JOYERÍA...</option>
                  {Object.keys(catalog).map(category => <option key={category} value={category}>{category}</option>)}
                </select>
                <select value={selected.linea} onChange={event => { const nextLine = event.target.value; updateProduct(selected.id, { linea: nextLine, subcategoria: nextLine && !detailedLines.has(nextLine) ? 'General' : '', tallas: {} }); }}>
                  <option value="">SELECCIONA OPCIÓN</option>
                  {lineOptions.map(option => <option key={option} value={option}>{option}</option>)}
                </select>
                {needsDetail && <select value={selected.subcategoria} onChange={event => updateProduct(selected.id, { subcategoria: event.target.value, tallas: {} })}>
                  <option value="">SELECCIONA SUBCATEGORÍA</option>
                  {jewelrySubcategories.map(subcategory => <option key={subcategory} value={subcategory}>{subcategory}</option>)}
                </select>}
                <input value={selected.titulo} onChange={event => updateProduct(selected.id, { titulo: event.target.value })} placeholder="TÍTULO DEL PRODUCTO" aria-label="Título del producto" />
                <select value={selected.color} onChange={event => updateProduct(selected.id, { color: event.target.value })}>
                  <option value="">COLOR</option>
                  <option value="Silver">SILVER</option>
                  <option value="Gold">GOLD</option>
                  <option value="Black">BLACK</option>
                  <option value="White">WHITE</option>
                </select>
                <label className="text-[9px] uppercase tracking-[0.15em] text-gray-500">
                  Costo base (página)
                  <input type="number" min="0" step="0.01" value={selected.costo_base ?? ''} onChange={event => updateProduct(selected.id, { costo_base: event.target.value })} placeholder="COSTO BASE" className="mt-2 w-full" />
                </label>
                <label className="text-[9px] uppercase tracking-[0.15em] text-gray-500">
                  Costo real (c/ adicionales)
                  <input type="number" min="0" step="0.01" value={selected.costo} onChange={event => updateProduct(selected.id, { costo: event.target.value, precio: (Number(event.target.value) * (1 + selected.margen / 100)).toFixed(2) })} placeholder="COSTO REAL" className="mt-2 w-full" />
                </label>
                <input type="number" min="0" step="0.01" value={selected.precio} onChange={event => updateProduct(selected.id, { precio: event.target.value })} placeholder="PRECIO DE VENTA" />
                <label className="text-[9px] uppercase tracking-[0.15em] text-gray-500">
                  PORCENTAJE DEL INVERSIONISTA (%)
                  <input type="number" min="0" max="100" step="0.01" value={selected.porcentaje_inversionista ?? 0} onChange={event => updateProduct(selected.id, { porcentaje_inversionista: event.target.value })} className="mt-2 w-full" />
                </label>
              </div>
              {importLotsError && <p role="alert" className="mt-4 text-[9px] tracking-[0.12em] uppercase text-amber-300">{importLotsError}</p>}

              {Number(selected.costo) > 0 && (
                <div className="bulk-price-recommendations mt-6">
                  <p className="text-[9px] tracking-[0.2em] uppercase text-gray-500 mb-3">Recomendaciones de ganancia</p>
                  {margins.map(margin => <button key={margin} type="button" onClick={() => setMargin(margin)} className={selected.margen === margin ? 'is-selected' : ''}>{margin}%<small>${(Number(selected.costo) * (1 + margin / 100)).toFixed(2)}</small></button>)}
                  <span className="text-[9px] text-gray-500 ml-2">Sugerido: ${calculatedPrice.toFixed(2)}</span>
                </div>
              )}

              {selected.subcategoria === 'Anillos' && (
                <div className="bulk-ring-sizes mt-6">
                  <p className="text-[9px] tracking-[0.2em] uppercase text-gray-500 mb-3">Tallas 5 a 12</p>
                  {ringSizes.map(size => <label key={size} onClick={() => updateProduct(selected.id, { tallas: { ...selected.tallas, [size]: Number(selected.tallas[size] || 0) + 1 } })}>{size}<input type="number" min="0" value={selected.tallas[size] || ''} onClick={event => event.stopPropagation()} onChange={event => updateProduct(selected.id, { tallas: { ...selected.tallas, [size]: event.target.value } })} placeholder="0" /></label>)}
                </div>
              )}

              {selected.subcategoria !== 'Anillos' && <input value={selected.disponibilidad} onChange={event => updateProduct(selected.id, { disponibilidad: event.target.value })} placeholder="STOCK O DISPONIBILIDAD" className="w-full mt-6" />}
              <textarea value={selected.descripcion} onChange={event => updateProduct(selected.id, { descripcion: event.target.value })} placeholder="DESCRIPCIÓN DEL PRODUCTO" rows={3} className="w-full mt-5" />
              <button type="button" onClick={() => setPreviewProduct(selected)} className="liquid-button w-full mt-6 py-4 text-[9px] font-bold tracking-[0.3em] uppercase">Ver tarjeta</button>
            </div>
          )}

        </>
      )}

      {previewProduct && (
        createPortal(
          <div className="bulk-product-preview-overlay fixed inset-0 z-[10000] flex items-center justify-center bg-transparent backdrop-blur-xl p-2 sm:p-4" onClick={() => setPreviewProduct(null)}>
            <div className="bulk-product-card glass-panel" role="dialog" aria-modal="true" aria-label={`Vista previa de ${previewProduct.titulo}`} onClick={event => event.stopPropagation()}>
              <button type="button" onClick={() => setPreviewProduct(null)} aria-label="Cerrar vista previa" className="absolute top-3 right-4 text-white text-2xl bg-transparent border-0 cursor-pointer z-10">×</button>
              <img loading="lazy" decoding="async" src={optimizeCloudinaryUrl(previewProduct.previewUrl, 600)} alt={previewProduct.titulo} className="object-cover bg-neutral-900/40" />
              <div className="bulk-product-card-info">
                <h2>{previewProduct.titulo || "\u00A0"}</h2>
                <p>{previewProduct.color || 'Color no especificado'}</p>
                <strong>${Number(previewProduct.precio || 0).toFixed(2)} USD</strong>
                {previewProduct.subcategoria === 'Anillos' && <div className="bulk-card-sizes">{ringSizes.filter(size => Number(previewProduct.tallas[size] || 0) > 0).map(size => <span key={size}>{size}<small>{previewProduct.tallas[size]}</small></span>)}</div>}
                <div className="bulk-card-actions">
                  <button type="button" disabled={saving} onClick={() => saveProduct(previewProduct, false)}>Guardar tarjeta</button>
                  <button type="button" disabled={saving} onClick={() => saveProduct(previewProduct, true)}>Guardar y publicar</button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )
      )}
    </div>
  );
}
