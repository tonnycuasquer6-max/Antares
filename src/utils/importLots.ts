import { supabase } from '../services/supabase';

export interface ImportLotProduct {
  quantity: number;
  sizes: Record<string, number>;
  manualQuantity?: boolean;
  manualSizes?: Record<string, boolean>;
}

export interface ImportLot {
  id: string;
  nombre: string;
  envio: number;
  aduana: number;
  empaquesMuestrarios: number;
  porcentajeSugeridoActivo: number;
  productos: Record<string, ImportLotProduct>;
}

interface ImportLotRow {
  id: string;
  nombre: string;
  envio: number | string;
  aduana: number | string;
  empaques_muestrarios: number | string;
  porcentaje_sugerido_activo: number | string;
  productos: unknown;
}

const isRecord = (value: unknown): value is Record<string, unknown> => (
  typeof value === 'object' && value !== null && !Array.isArray(value)
);

export const importLotFromRow = (row: ImportLotRow): ImportLot => ({
  id: row.id,
  nombre: row.nombre,
  envio: Number(row.envio) || 0,
  aduana: Number(row.aduana) || 0,
  empaquesMuestrarios: Number(row.empaques_muestrarios) || 0,
  porcentajeSugeridoActivo: Number(row.porcentaje_sugerido_activo) || 50,
  productos: isRecord(row.productos)
    ? Object.fromEntries(Object.entries(row.productos).filter(([, product]) => isRecord(product))) as Record<string, ImportLotProduct>
    : {}
});

export const fetchImportLots = async (): Promise<ImportLot[]> => {
  const { data, error } = await supabase
    .from('import_lotes')
    .select('id, nombre, envio, aduana, empaques_muestrarios, porcentaje_sugerido_activo, productos');

  if (error) throw error;
  return ((data || []) as ImportLotRow[]).map(importLotFromRow);
};

export const saveImportLots = async (lots: ImportLot[]): Promise<void> => {
  const rows: ImportLotRow[] = lots.map(lot => ({
    id: lot.id,
    nombre: lot.nombre,
    envio: lot.envio,
    aduana: lot.aduana,
    empaques_muestrarios: lot.empaquesMuestrarios,
    porcentaje_sugerido_activo: lot.porcentajeSugeridoActivo,
    productos: lot.productos
  }));
  const { error } = await supabase.from('import_lotes').upsert(rows, { onConflict: 'id' });
  if (error) throw error;
};
