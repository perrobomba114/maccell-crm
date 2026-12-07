CREATE SCHEMA IF NOT EXISTS catalogo_proveedores;
CREATE TABLE IF NOT EXISTS catalogo_proveedores.ofertas (
    proveedor text NOT NULL,
    categoria text NOT NULL,
    descripcion text NOT NULL,
    marca text NOT NULL,
    calidad text NOT NULL,
    codigo text NOT NULL,
    precios_ars numeric[] NOT NULL,
    disponibilidad text NOT NULL CHECK (disponibilidad IN ('disponible','agotado','consultar')),
    original jsonb NOT NULL,
    actualizado timestamptz NOT NULL DEFAULT transaction_timestamp()
);
CREATE INDEX IF NOT EXISTS ofertas_modelo ON catalogo_proveedores.ofertas USING gin
    (to_tsvector('simple', descripcion || ' ' || codigo || ' ' || marca));
GRANT USAGE ON SCHEMA catalogo_proveedores TO maccell_ia_lectura, catalogo_proveedores_sync;
GRANT SELECT ON catalogo_proveedores.ofertas TO maccell_ia_lectura;
GRANT SELECT, INSERT, DELETE ON catalogo_proveedores.ofertas TO catalogo_proveedores_sync;
