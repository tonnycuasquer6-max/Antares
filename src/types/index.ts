export interface Product {
  id: string | number;
  titulo: string;
  descripcion: string;
  costo?: number;
  costo_base?: number | null;
  precio: number;
  porcentaje_inversionista?: number;
  categoria: string;
  disponibilidad: string | number;
  subcategoria: string;
  color: string;
  tallas: Record<string, number> | string | null;
  imagen_url: string;
  vendido: boolean;
  publicado?: boolean;
  vendidos: number;
  estado_facebook?: 'publicado' | 'agotado' | 'no_publicado' | 'error';
  requiere_comprobacion?: boolean;
  created_at?: string;
}

export interface CartItem extends Product {
  cantidad: number;
  stockMaximo: number;
  tallaSeleccionada?: string;
}

export interface Star {
  id: number;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  active: boolean;
}

export interface PerfilForm {
  tratamiento: string;
  nombre: string;
  apellidos: string;
  dia: string;
  mes: string;
  anio: string;
  prefijo: string;
  telefono: string;
  newsletter: boolean;
}

export interface PedidoData {
  id: string | number;
  cliente_nombre: string;
  cliente_telefono: string;
  productos: string;
  total_envio: number;
  estado: 'En progreso' | 'Completado' | 'Cancelado';
  comprobante_url: string;
  link_maps: string;
  retiro_socio?: boolean;
  created_at?: string;
}

export interface EnvioConfig {
  tipo: 'local' | 'domicilio';
  linkMaps: string;
}

export interface User {
  id: string;
  email?: string;
  user_metadata?: {
    [key: string]: unknown;
    tratamiento?: string;
    first_name?: string;
    second_name?: string;
    last_name?: string;
    second_last_name?: string;
    telefono?: string;
  };
}

export interface NuevaPieza {
  titulo: string;
  categoria?: string;
  descripcion: string;
  costo: string | number;
  costo_base?: string | number;
  precio: string | number;
  porcentaje_inversionista?: string | number;
  disponibilidad: string;
  subcategoria: string;
  tallas: Record<string, number | string>;
  color: string;
  imagen: File | null;
  imagen_url: string;
}

export interface Sector {
  nombre: string;
  precio: number;
}

export type TallasType = Record<string, number | string>;