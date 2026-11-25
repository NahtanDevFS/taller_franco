import { randomUUID } from "node:crypto";
import { TEST_USER_ID } from "./db";

type Handler = (req: Request, ctx?: any) => Promise<Response>;

export interface Respuesta<T = any> {
  status: number;
  body: T;
}

/** llama un route handler de Next como lo haría el navegador */
export async function llamar<T = any>(
  handler: Handler,
  opts: {
    url?: string;
    method?: string;
    body?: any;
    params?: Record<string, string>;
  } = {}
): Promise<Respuesta<T>> {
  const req = new Request(`http://localhost${opts.url ?? "/"}`, {
    method: opts.method ?? "GET",
    headers: { "Content-Type": "application/json" },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const ctx = opts.params ? { params: Promise.resolve(opts.params) } : undefined;
  const res = await handler(req, ctx);
  const text = await res.text();
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {}
  return { status: res.status, body };
}

export interface ItemVenta {
  producto_id: number;
  cantidad: number;
  precio: number;
  datos_extra?: Record<string, any>;
}

/** payload de venta como lo arma el POS */
export function payloadVenta(items: ItemVenta[], extra: Record<string, any> = {}) {
  const subtotal = items.reduce((a, i) => a + i.cantidad * i.precio, 0);
  const descuento = extra.descuento ?? 0;
  return {
    usuario_id: TEST_USER_ID,
    cliente: "CF",
    total: subtotal - descuento,
    descuento,
    estado: "completada",
    idempotency_key: randomUUID(),
    items,
    ...extra,
  };
}
