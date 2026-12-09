-- =====================================================================
-- AMB · Fotos de productos (Supabase Storage)
--
-- Crea la carpeta "productos" para las fotos y sus permisos. Pégalo en el
-- SQL Editor y presiona "Run".
--
--  * La carpeta es pública: cualquiera con el enlace puede VER una foto
--    (sirve también para el catálogo en línea del futuro). Son fotos de
--    producto, nada privado.
--  * Solo el dueño puede subir, cambiar o borrar fotos.
--  * Máximo 2 MB por foto y solo imágenes (el panel ya las reduce antes
--    de subirlas, normalmente quedan en menos de 200 KB).
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('productos', 'productos', true, 2097152, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy fotos_productos_leer on storage.objects
  for select to authenticated
  using (bucket_id = 'productos');

create policy fotos_productos_subir on storage.objects
  for insert to authenticated
  with check (bucket_id = 'productos' and public.es_dueno());

create policy fotos_productos_editar on storage.objects
  for update to authenticated
  using (bucket_id = 'productos' and public.es_dueno())
  with check (bucket_id = 'productos' and public.es_dueno());

create policy fotos_productos_borrar on storage.objects
  for delete to authenticated
  using (bucket_id = 'productos' and public.es_dueno());
