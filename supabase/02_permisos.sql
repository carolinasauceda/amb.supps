-- =====================================================================
-- AMB · Permisos para usuarios con sesión iniciada (rol "authenticated")
--
-- Los proyectos nuevos de Supabase ya no dan permisos automáticos sobre
-- las tablas, así que sin esto el panel marca "permission denied for
-- table ...". Pégalo en el SQL Editor y presiona "Run". Se puede correr
-- más de una vez sin problema.
--
-- Esto solo abre la puerta: QUÉ puede ver o cambiar cada persona lo siguen
-- decidiendo las reglas de acceso (RLS) de 01_esquema.sql. Ventas y
-- movimientos siguen sin escritura directa: se escriben con las funciones.
-- =====================================================================

-- Lectura (las reglas RLS filtran por usuario activo / dueño)
grant select on
  public.perfiles,
  public.ubicaciones,
  public.productos,
  public.costos_producto,
  public.clientes,
  public.ventas,
  public.venta_items,
  public.movimientos,
  public.pedidos,
  public.pedido_items,
  public.existencias,
  public.existencias_resumen
to authenticated;

-- Escritura directa solo donde el panel la necesita
grant update (nombre, rol, activo) on public.perfiles to authenticated;
grant insert, update on public.ubicaciones     to authenticated;
grant insert, update on public.productos       to authenticated;
grant insert, update on public.costos_producto to authenticated;
grant insert, update on public.clientes        to authenticated;
grant update on public.pedidos                 to authenticated;

-- El visitante anónimo sigue sin acceso a nada
revoke all on all tables in schema public from anon;
