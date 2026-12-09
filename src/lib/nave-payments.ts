import { z } from "zod";

export class NaveError extends Error {}
export class NaveAuthError extends NaveError {}
export const paymentIdFormat = /^[A-Za-z0-9_-]{1,128}$/;
const endpoints = {
    sandbox: ["https://homoservices.apinaranja.com", "https://api-sandbox.ranty.io"],
    produccion: ["https://services.apinaranja.com", "https://api.ranty.io"],
} as const;

export function naveEnvironmentConfig(env = process.env) {
    const environment = env.NAVE_ENVIRONMENT;
    if (environment !== "produccion" && environment !== "sandbox")
        throw new NaveError("Falta configurar el ambiente de Nave.");
    if (environment === "sandbox" && env.NODE_ENV === "production")
        throw new NaveError("La caja productiva requiere credenciales productivas.");
    const prefix = environment === "sandbox" ? "NAVE_SANDBOX_" : "NAVE_PRODUCTION_";
    const clientId = env[prefix + "CLIENT_ID"];
    const secret = env[prefix + "CLIENT_SECRET"];
    if (!clientId || !secret) throw new NaveError("Faltan las credenciales del comercio.");
    return { environment, clientId, secret, endpoints: endpoints[environment], prefix };
}

export function naveConfig(branchId: string, env = process.env) {
    const config = naveEnvironmentConfig(env);
    const prefix = config.prefix;
    let mappings: Record<string, string>;
    try {
        mappings = z.record(z.string(), z.uuid()).parse(JSON.parse(env[prefix + "BRANCH_POS"] || "{}"));
    } catch {
        throw new NaveError("Revisá la configuración de POS por sucursal.");
    }
    const values = Object.values(mappings).map(value => value.toLowerCase());
    const posId = Object.hasOwn(mappings, branchId) && mappings[branchId].toLowerCase();
    if (!posId || new Set(values).size !== values.length)
        throw new NaveError("Revisá el POS de esta sucursal.");
    return { ...config, posId };
}

export function isNaveConfiguredForBranch(branchId: string, env = process.env) {
    try {
        naveConfig(branchId, env);
        return true;
    } catch (error) {
        if (error instanceof NaveError) return false;
        throw error;
    }
}

const money = z.object({ currency: z.literal("ARS"), value: z.string().regex(/^\d+(\.\d{1,2})?$/) });
const payment = z.object({
    id: z.string(), external_payment_id: z.string().nullish(), payment_request_id: z.string().nullish(), payment_type: z.literal("static_qr"),
    status: z.object({ name: z.literal("APPROVED") }),
    seller: z.object({ pos_id: z.uuid() }),
    transactions: z.tuple([z.object({ transaction_type: z.literal("PURCHASE"), amount: money })]),
});

function cents(value: string) {
    const [whole, fraction = ""] = value.split(".");
    return BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
}

type Config = ReturnType<typeof naveConfig>;

async function accessToken(config: ReturnType<typeof naveEnvironmentConfig>, request: typeof fetch) {
    const [auth] = config.endpoints;
    const options = { cache: "no-store", redirect: "error" } as const;
    const tokenResponse = await request(auth + "/security-ms/api/security/auth0/b2b/m2msPrivate", {
        ...options, method: "POST", signal: AbortSignal.timeout(10000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: config.clientId, client_secret: config.secret,
            audience: "https://api.ranty.io/integrations", grant_type: "client_credentials" }),
    });
    if (!tokenResponse.ok) throw new NaveAuthError("Nave rechazó la autenticación.");
    const token = z.object({ access_token: z.string().min(1) }).safeParse(await tokenResponse.json());
    if (!token.success) throw new NaveAuthError("Nave devolvió una autenticación inválida.");
    return token.data.access_token;
}

export async function naveRequest(config: ReturnType<typeof naveEnvironmentConfig>, path: string, body?: object, request = fetch) {
    const token = await accessToken(config, request).catch(() => {
        throw new NaveAuthError("No se pudo autenticar el comercio en Nave.");
    });
    const api = config.endpoints[1];
    const options = { cache: "no-store", redirect: "error" } as const;
    return request(api + path, {
        ...options, signal: AbortSignal.timeout(10000), method: body ? "POST" : "GET",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
    });
}

export async function readApprovedPayment(config: Config, id: string, amount: number, request = fetch) {
    if (!paymentIdFormat.test(id)) throw new NaveError("ID de pago inválido.");
    const response = await naveRequest(config, "/integrations/payments/" + id, undefined, request);
    if (!response.ok) throw new NaveError(response.status === 404 ? "Nave no encontró el pago." : "Nave no pudo confirmar el pago.");
    const parsed = payment.safeParse(await response.json());
    if (!parsed.success || parsed.data.id !== id || parsed.data.seller.pos_id.toLowerCase() !== config.posId)
        throw new NaveError("El pago no acredita una compra aprobada por QR fijo en esta sucursal.");
    const amountCents = cents(parsed.data.transactions[0].amount.value);
    if (!Number.isFinite(amount) || amount <= 0 || !/^\d+(\.\d{1,2})?$/.test(String(amount)) || cents(String(amount)) !== amountCents)
        throw new NaveError("El importe del pago difiere del importe QR de la venta.");
    return { amountCents, external: parsed.data.external_payment_id, intent: parsed.data.payment_request_id };
}

export async function verifyNavePayment(config: Config, id: string, amount: number, request = fetch) {
    return (await readApprovedPayment(config, id, amount, request)).amountCents;
}
