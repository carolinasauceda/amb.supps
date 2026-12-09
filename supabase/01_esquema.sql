-- =====================================================================
-- AMB Mind and Body · Inventario y ventas (Supabase / Postgres)
--
-- Cómo usarlo: en Supabase abre "SQL Editor", pega TODO este archivo y
-- presiona "Run". Está pensado para correrse una sola vez en un proyecto
-- nuevo. Al final hay instrucciones para dar de alta al dueño.
--
-- Ideas principales:
--  * Las existencias NO se guardan en una columna: se calculan sumando la
--    tabla "movimientos" (entradas, ventas, traslados, ajustes...). Así
--    siempre se sabe por qué cambió una cantidad.
--  * Nadie escribe directo en ventas ni en movimientos: todo pasa por las
--    funciones de abajo (registrar_venta, registrar_traslado...), que
--    validan existencias y guardan todo junto o nada.
--  * Roles: 'dueno' (todo, incluidos costos y usuarios) y 'ayudante'
--    (ventas, entradas, traslados; no ve costos).
--  * Consignación: cada punto de venta es una "ubicación" con sus propias
--    existencias. En el corte se registra como venta lo que ya no está.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Usuarios del panel
-- ---------------------------------------------------------------------
create table public.perfiles (
  id        uuid primary key references auth.users (id) on delete cascade,
  email     text not null,
  nombre    text,
  rol       text not null default 'ayudante' check (rol in ('dueno', 'ayudante')),
  activo    boolean not null default false,   -- el dueño activa a cada persona desde el panel
  creado_en timestamptz not null default now()
);

-- Cada usuario nuevo de Supabase Auth recibe un perfil inactivo.
create function public.crear_perfil()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.perfiles (id, email) values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger al_crear_usuario
  after insert on auth.users
  for each row execute function public.crear_perfil();

-- Ayudantes para las reglas de acceso (security definer para no caer en
-- recursión con las reglas de la propia tabla perfiles).
create function public.es_usuario_activo()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and activo);
$$;

create function public.es_dueno()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and activo and rol = 'dueno');
$$;


-- ---------------------------------------------------------------------
-- 2. Catálogo
-- ---------------------------------------------------------------------
create table public.ubicaciones (
  id        bigint generated always as identity primary key,
  nombre    text not null unique,
  tipo      text not null check (tipo in ('almacen', 'punto_venta')),
  activo    boolean not null default true,
  creado_en timestamptz not null default now()
);

create table public.productos (
  id             bigint generated always as identity primary key,
  marca          text not null,
  nombre         text not null,
  sabor          text,
  presentacion   text,                       -- p. ej. "5 lb", "300 g", "30 servicios"
  categoria      text not null default 'otro'
                 check (categoria in ('proteina', 'creatina', 'pre-entreno', 'mujer', 'otro')),
  sku            text unique,                -- opcional: código de barras o clave interna
  precio         numeric(10,2) not null check (precio >= 0),
  stock_minimo   integer not null default 0 check (stock_minimo >= 0),
  imagen_url     text,
  publico        boolean not null default false,  -- para el catálogo público del futuro
  activo         boolean not null default true,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

-- Los costos van aparte para que solo el dueño los vea.
create table public.costos_producto (
  producto_id    bigint primary key references public.productos (id) on delete cascade,
  costo          numeric(10,2) not null check (costo >= 0),
  actualizado_en timestamptz not null default now()
);

create table public.clientes (
  id        bigint generated always as identity primary key,
  nombre    text not null,
  telefono  text unique,                    -- sirve para la tarjeta de lealtad
  notas     text,
  creado_en timestamptz not null default now()
);

create function public.tocar_actualizado_en()
returns trigger
language plpgsql
as $$
begin
  new.actualizado_en := now();
  return new;
end;
$$;

create trigger productos_actualizado_en
  before update on public.productos
  for each row execute function public.tocar_actualizado_en();


-- ---------------------------------------------------------------------
-- 3. Ventas y movimientos de inventario
-- ---------------------------------------------------------------------
create table public.ventas (
  id           bigint generated always as identity primary key,
  fecha        timestamptz not null default now(),
  ubicacion_id bigint not null references public.ubicaciones (id),
  canal        text not null default 'whatsapp'
               check (canal in ('whatsapp', 'punto_venta', 'instagram', 'otro')),
  cliente_id   bigint references public.clientes (id),
  metodo_pago  text not null default 'efectivo'
               check (metodo_pago in ('efectivo', 'transferencia', 'tarjeta', 'otro')),
  estado_pago  text not null default 'pagada' check (estado_pago in ('pagada', 'pendiente')),
  cobrada_en   timestamptz,
  total        numeric(12,2) not null default 0,
  notas        text,
  cancelada    boolean not null default false,
  cancelada_en timestamptz,
  motivo_cancelacion text,
  creado_por   uuid references public.perfiles (id),
  creado_en    timestamptz not null default now()
);

create table public.venta_items (
  id              bigint generated always as identity primary key,
  venta_id        bigint not null references public.ventas (id) on delete cascade,
  producto_id     bigint not null references public.productos (id),
  cantidad        integer not null check (cantidad > 0),
  precio_unitario numeric(10,2) not null check (precio_unitario >= 0)
);

-- Cada fila suma (+) o resta (-) piezas de un producto en una ubicación.
create table public.movimientos (
  id           bigint generated always as identity primary key,
  fecha        timestamptz not null default now(),
  producto_id  bigint not null references public.productos (id),
  ubicacion_id bigint not null references public.ubicaciones (id),
  cantidad     integer not null check (cantidad <> 0),
  tipo         text not null check (tipo in ('entrada', 'venta', 'traslado', 'ajuste', 'cancelacion')),
  venta_id     bigint references public.ventas (id),
  traslado_id  uuid,                        -- agrupa la salida y la entrada de un traslado
  notas        text,
  creado_por   uuid references public.perfiles (id),
  creado_en    timestamptz not null default now()
);

create index movimientos_producto_ubicacion on public.movimientos (producto_id, ubicacion_id);
create index ventas_fecha on public.ventas (fecha);
create index venta_items_venta on public.venta_items (venta_id);


-- ---------------------------------------------------------------------
-- 4. Pedidos (para el futuro pedido en línea; por ahora solo el panel los ve)
-- ---------------------------------------------------------------------
create table public.pedidos (
  id             bigint generated always as identity primary key,
  creado_en      timestamptz not null default now(),
  nombre_cliente text not null,
  telefono       text not null,
  zona_entrega   text,
  notas          text,
  estado         text not null default 'nuevo'
                 check (estado in ('nuevo', 'confirmado', 'entregado', 'cancelado')),
  venta_id       bigint references public.ventas (id)   -- al confirmarlo se vuelve venta
);

create table public.pedido_items (
  id          bigint generated always as identity primary key,
  pedido_id   bigint not null references public.pedidos (id) on delete cascade,
  producto_id bigint not null references public.productos (id),
  cantidad    integer not null check (cantidad > 0)
);


-- ---------------------------------------------------------------------
-- 5. Vistas de existencias (respetan las reglas de acceso de quien consulta)
-- ---------------------------------------------------------------------
create view public.existencias
with (security_invoker = on) as
select m.producto_id, m.ubicacion_id, sum(m.cantidad)::integer as cantidad
from public.movimientos m
group by m.producto_id, m.ubicacion_id;

create view public.existencias_resumen
with (security_invoker = on) as
select
  p.id as producto_id,
  p.marca, p.nombre, p.sabor, p.presentacion, p.categoria, p.precio, p.stock_minimo,
  coalesce(sum(m.cantidad) filter (where u.tipo = 'almacen'), 0)::integer     as en_almacen,
  coalesce(sum(m.cantidad) filter (where u.tipo = 'punto_venta'), 0)::integer as en_puntos_venta,
  coalesce(sum(m.cantidad), 0)::integer                                        as total,
  coalesce(sum(m.cantidad), 0) <= p.stock_minimo                               as bajo
from public.productos p
left join public.movimientos m on m.producto_id = p.id
left join public.ubicaciones u on u.id = m.ubicacion_id
where p.activo
group by p.id;


-- ---------------------------------------------------------------------
-- 6. Funciones para registrar operaciones (lo único que escribe en
--    ventas y movimientos)
-- ---------------------------------------------------------------------

-- Existencia actual de un producto en una ubicación.
create function public.existencia(p_producto_id bigint, p_ubicacion_id bigint)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(cantidad), 0)::integer
  from public.movimientos
  where producto_id = p_producto_id and ubicacion_id = p_ubicacion_id;
$$;

-- Venta. p_items: [{"producto_id": 1, "cantidad": 2, "precio_unitario": 650}, ...]
-- Valida que haya existencias en la ubicación; guarda venta, partidas y
-- movimientos juntos. Devuelve el id de la venta.
create function public.registrar_venta(
  p_ubicacion_id bigint,
  p_items        jsonb,
  p_canal        text        default 'whatsapp',
  p_metodo_pago  text        default 'efectivo',
  p_estado_pago  text        default 'pagada',
  p_cliente_id   bigint      default null,
  p_fecha        timestamptz default now(),
  p_notas        text        default null
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_venta_id bigint;
  r record;
begin
  if not public.es_usuario_activo() then
    raise exception 'No tienes permiso para registrar ventas' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'La venta no tiene productos';
  end if;
  if not exists (select 1 from public.ubicaciones where id = p_ubicacion_id and activo) then
    raise exception 'La ubicación no existe o está inactiva';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_items) as i(producto_id bigint, cantidad integer, precio_unitario numeric)
    where i.producto_id is null or i.cantidad is null or i.cantidad <= 0
       or i.precio_unitario is null or i.precio_unitario < 0
  ) then
    raise exception 'Revisa las cantidades y los precios de la venta';
  end if;

  -- Bloquea los productos (en orden fijo) para que dos ventas al mismo
  -- tiempo no vendan la misma pieza.
  perform 1 from public.productos p
  where p.id in (select (e ->> 'producto_id')::bigint from jsonb_array_elements(p_items) e)
  order by p.id
  for update;

  for r in
    select i.producto_id, sum(i.cantidad)::integer as pedidas,
           pr.id as existe, pr.activo, pr.marca || ' ' || pr.nombre || coalesce(' ' || pr.sabor, '') as descripcion
    from jsonb_to_recordset(p_items) as i(producto_id bigint, cantidad integer, precio_unitario numeric)
    left join public.productos pr on pr.id = i.producto_id
    group by i.producto_id, pr.id
  loop
    if r.existe is null or not r.activo then
      raise exception 'El producto % no existe o está inactivo', r.producto_id;
    end if;
    if r.pedidas > public.existencia(r.producto_id, p_ubicacion_id) then
      raise exception 'No hay suficiente "%": hay %, se piden %',
        r.descripcion, public.existencia(r.producto_id, p_ubicacion_id), r.pedidas;
    end if;
  end loop;

  insert into public.ventas (fecha, ubicacion_id, canal, cliente_id, metodo_pago, estado_pago,
                             cobrada_en, notas, creado_por)
  values (coalesce(p_fecha, now()), p_ubicacion_id, p_canal, p_cliente_id, p_metodo_pago, p_estado_pago,
          case when p_estado_pago = 'pagada' then now() end, p_notas, auth.uid())
  returning id into v_venta_id;

  insert into public.venta_items (venta_id, producto_id, cantidad, precio_unitario)
  select v_venta_id, i.producto_id, i.cantidad, i.precio_unitario
  from jsonb_to_recordset(p_items) as i(producto_id bigint, cantidad integer, precio_unitario numeric);

  insert into public.movimientos (fecha, producto_id, ubicacion_id, cantidad, tipo, venta_id, creado_por)
  select coalesce(p_fecha, now()), i.producto_id, p_ubicacion_id, -i.cantidad, 'venta', v_venta_id, auth.uid()
  from jsonb_to_recordset(p_items) as i(producto_id bigint, cantidad integer, precio_unitario numeric);

  update public.ventas
  set total = (select sum(cantidad * precio_unitario) from public.venta_items where venta_id = v_venta_id)
  where id = v_venta_id;

  return v_venta_id;
end;
$$;

-- Entrada de mercancía (compra al proveedor) a una ubicación.
create function public.registrar_entrada(
  p_producto_id  bigint,
  p_ubicacion_id bigint,
  p_cantidad     integer,
  p_notas        text default null
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id bigint;
begin
  if not public.es_usuario_activo() then
    raise exception 'No tienes permiso para registrar entradas' using errcode = '42501';
  end if;
  if p_cantidad is null or p_cantidad <= 0 then
    raise exception 'La cantidad debe ser mayor a cero';
  end if;
  insert into public.movimientos (producto_id, ubicacion_id, cantidad, tipo, notas, creado_por)
  values (p_producto_id, p_ubicacion_id, p_cantidad, 'entrada', p_notas, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- Traslado entre ubicaciones (p. ej. del almacén a un gimnasio en consignación).
-- p_items: [{"producto_id": 1, "cantidad": 3}, ...]
create function public.registrar_traslado(
  p_origen_id  bigint,
  p_destino_id bigint,
  p_items      jsonb,
  p_notas      text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_traslado uuid := gen_random_uuid();
  r record;
begin
  if not public.es_usuario_activo() then
    raise exception 'No tienes permiso para registrar traslados' using errcode = '42501';
  end if;
  if p_origen_id = p_destino_id then
    raise exception 'El origen y el destino deben ser distintos';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El traslado no tiene productos';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_items) as i(producto_id bigint, cantidad integer)
    where i.producto_id is null or i.cantidad is null or i.cantidad <= 0
  ) then
    raise exception 'Revisa las cantidades del traslado';
  end if;

  perform 1 from public.productos p
  where p.id in (select (e ->> 'producto_id')::bigint from jsonb_array_elements(p_items) e)
  order by p.id
  for update;

  for r in
    select i.producto_id, sum(i.cantidad)::integer as cantidad
    from jsonb_to_recordset(p_items) as i(producto_id bigint, cantidad integer)
    group by i.producto_id
  loop
    if r.cantidad > public.existencia(r.producto_id, p_origen_id) then
      raise exception 'No hay suficiente del producto % en el origen: hay %, se piden %',
        r.producto_id, public.existencia(r.producto_id, p_origen_id), r.cantidad;
    end if;
    insert into public.movimientos (producto_id, ubicacion_id, cantidad, tipo, traslado_id, notas, creado_por)
    values (r.producto_id, p_origen_id,  -r.cantidad, 'traslado', v_traslado, p_notas, auth.uid()),
           (r.producto_id, p_destino_id,  r.cantidad, 'traslado', v_traslado, p_notas, auth.uid());
  end loop;

  return v_traslado;
end;
$$;

-- Ajuste por conteo físico: se indica cuántas piezas HAY en realidad y la
-- función registra la diferencia. Solo el dueño.
create function public.registrar_ajuste(
  p_producto_id     bigint,
  p_ubicacion_id    bigint,
  p_cantidad_contada integer,
  p_notas           text
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_diferencia integer;
begin
  if not public.es_dueno() then
    raise exception 'Solo el dueño puede hacer ajustes de inventario' using errcode = '42501';
  end if;
  if p_cantidad_contada is null or p_cantidad_contada < 0 then
    raise exception 'La cantidad contada no puede ser negativa';
  end if;
  if coalesce(trim(p_notas), '') = '' then
    raise exception 'Escribe el motivo del ajuste';
  end if;

  perform 1 from public.productos where id = p_producto_id for update;
  v_diferencia := p_cantidad_contada - public.existencia(p_producto_id, p_ubicacion_id);
  if v_diferencia <> 0 then
    insert into public.movimientos (producto_id, ubicacion_id, cantidad, tipo, notas, creado_por)
    values (p_producto_id, p_ubicacion_id, v_diferencia, 'ajuste', p_notas, auth.uid());
  end if;
  return v_diferencia;
end;
$$;

-- Cancelar una venta: regresa las piezas a la ubicación. Solo el dueño.
create function public.cancelar_venta(p_venta_id bigint, p_motivo text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_venta public.ventas;
begin
  if not public.es_dueno() then
    raise exception 'Solo el dueño puede cancelar ventas' using errcode = '42501';
  end if;
  select * into v_venta from public.ventas where id = p_venta_id for update;
  if not found then
    raise exception 'La venta no existe';
  end if;
  if v_venta.cancelada then
    raise exception 'La venta ya estaba cancelada';
  end if;

  insert into public.movimientos (producto_id, ubicacion_id, cantidad, tipo, venta_id, notas, creado_por)
  select vi.producto_id, v_venta.ubicacion_id, vi.cantidad, 'cancelacion', p_venta_id, p_motivo, auth.uid()
  from public.venta_items vi
  where vi.venta_id = p_venta_id;

  update public.ventas
  set cancelada = true, cancelada_en = now(), motivo_cancelacion = p_motivo
  where id = p_venta_id;
end;
$$;

-- Marcar como cobrada una venta pendiente (p. ej. al recoger el dinero de un punto de venta).
create function public.marcar_venta_cobrada(p_venta_id bigint, p_metodo_pago text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.es_usuario_activo() then
    raise exception 'No tienes permiso' using errcode = '42501';
  end if;
  update public.ventas
  set estado_pago = 'pagada',
      cobrada_en  = now(),
      metodo_pago = coalesce(p_metodo_pago, metodo_pago)
  where id = p_venta_id and not cancelada and estado_pago = 'pendiente';
  if not found then
    raise exception 'La venta no existe, está cancelada o ya estaba cobrada';
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- 7. Reglas de acceso (RLS)
--    Sin una regla que lo permita, nadie puede leer ni escribir.
-- ---------------------------------------------------------------------
alter table public.perfiles        enable row level security;
alter table public.ubicaciones     enable row level security;
alter table public.productos       enable row level security;
alter table public.costos_producto enable row level security;
alter table public.clientes        enable row level security;
alter table public.ventas          enable row level security;
alter table public.venta_items     enable row level security;
alter table public.movimientos     enable row level security;
alter table public.pedidos         enable row level security;
alter table public.pedido_items    enable row level security;

-- perfiles: cada quien ve el suyo; el dueño ve y edita todos.
create policy perfiles_leer on public.perfiles
  for select to authenticated using (id = auth.uid() or public.es_dueno());
create policy perfiles_editar on public.perfiles
  for update to authenticated using (public.es_dueno()) with check (public.es_dueno());

-- ubicaciones y productos: los usuarios activos leen; el dueño da de alta y edita.
create policy ubicaciones_leer on public.ubicaciones
  for select to authenticated using (public.es_usuario_activo());
create policy ubicaciones_alta on public.ubicaciones
  for insert to authenticated with check (public.es_dueno());
create policy ubicaciones_editar on public.ubicaciones
  for update to authenticated using (public.es_dueno()) with check (public.es_dueno());

create policy productos_leer on public.productos
  for select to authenticated using (public.es_usuario_activo());
create policy productos_alta on public.productos
  for insert to authenticated with check (public.es_dueno());
create policy productos_editar on public.productos
  for update to authenticated using (public.es_dueno()) with check (public.es_dueno());

-- costos: solo el dueño.
create policy costos_dueno on public.costos_producto
  for all to authenticated using (public.es_dueno()) with check (public.es_dueno());

-- clientes: los usuarios activos leen, dan de alta y editan.
create policy clientes_leer on public.clientes
  for select to authenticated using (public.es_usuario_activo());
create policy clientes_alta on public.clientes
  for insert to authenticated with check (public.es_usuario_activo());
create policy clientes_editar on public.clientes
  for update to authenticated using (public.es_usuario_activo()) with check (public.es_usuario_activo());

-- ventas, partidas y movimientos: solo lectura; se escriben con las funciones.
create policy ventas_leer on public.ventas
  for select to authenticated using (public.es_usuario_activo());
create policy venta_items_leer on public.venta_items
  for select to authenticated using (public.es_usuario_activo());
create policy movimientos_leer on public.movimientos
  for select to authenticated using (public.es_usuario_activo());

-- pedidos: por ahora solo el panel (el público todavía no puede crear pedidos).
create policy pedidos_leer on public.pedidos
  for select to authenticated using (public.es_usuario_activo());
create policy pedidos_editar on public.pedidos
  for update to authenticated using (public.es_usuario_activo()) with check (public.es_usuario_activo());
create policy pedido_items_leer on public.pedido_items
  for select to authenticated using (public.es_usuario_activo());


-- ---------------------------------------------------------------------
-- 8. Permisos: el visitante anónimo no toca nada de esto todavía.
-- ---------------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke all on public.existencias, public.existencias_resumen from anon;

revoke execute on function public.crear_perfil() from public, anon, authenticated;
revoke execute on function public.tocar_actualizado_en() from public, anon, authenticated;

revoke execute on function
  public.es_usuario_activo(),
  public.es_dueno(),
  public.existencia(bigint, bigint),
  public.registrar_venta(bigint, jsonb, text, text, text, bigint, timestamptz, text),
  public.registrar_entrada(bigint, bigint, integer, text),
  public.registrar_traslado(bigint, bigint, jsonb, text),
  public.registrar_ajuste(bigint, bigint, integer, text),
  public.cancelar_venta(bigint, text),
  public.marcar_venta_cobrada(bigint, text)
from public, anon;

grant execute on function
  public.es_usuario_activo(),
  public.es_dueno(),
  public.existencia(bigint, bigint),
  public.registrar_venta(bigint, jsonb, text, text, text, bigint, timestamptz, text),
  public.registrar_entrada(bigint, bigint, integer, text),
  public.registrar_traslado(bigint, bigint, jsonb, text),
  public.registrar_ajuste(bigint, bigint, integer, text),
  public.cancelar_venta(bigint, text),
  public.marcar_venta_cobrada(bigint, text)
to authenticated;


-- Permisos de tabla para usuarios con sesión (los proyectos nuevos de
-- Supabase no los dan solos). Mismo contenido que 02_permisos.sql.
grant select on
  public.perfiles, public.ubicaciones, public.productos, public.costos_producto,
  public.clientes, public.ventas, public.venta_items, public.movimientos,
  public.pedidos, public.pedido_items, public.existencias, public.existencias_resumen
to authenticated;
grant update (nombre, rol, activo) on public.perfiles to authenticated;
grant insert, update on public.ubicaciones     to authenticated;
grant insert, update on public.productos       to authenticated;
grant insert, update on public.costos_producto to authenticated;
grant insert, update on public.clientes        to authenticated;
grant update on public.pedidos                 to authenticated;


-- ---------------------------------------------------------------------
-- 9. Datos iniciales
-- ---------------------------------------------------------------------
insert into public.ubicaciones (nombre, tipo) values
  ('Almacén AMB',        'almacen'),
  ('Ores Gym - Girls',   'punto_venta'),
  ('Elevate sportswear', 'punto_venta');


-- =====================================================================
-- DESPUÉS DE CORRER ESTE ARCHIVO
--
-- 1. Authentication > Sign In / Providers: desactiva "Allow new users to
--    sign up" (así nadie puede crearse una cuenta por su cuenta).
-- 2. Authentication > Users > "Add user": crea el usuario del dueño con
--    su correo y contraseña.
-- 3. Vuelve al SQL Editor y corre esto con el correo del dueño:
--
--      update public.perfiles
--      set rol = 'dueno', activo = true, nombre = 'Nombre del dueño'
--      where email = 'correo-del-dueno@ejemplo.com';
--
-- Para los ayudantes: se crean igual en "Add user" (o con "Invite") y
-- el dueño los activa desde el panel.
-- =====================================================================
