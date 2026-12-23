-- Fase 11: los cambios de estado de una cita (UPDATE) deben llegar por
-- Realtime solo a quienes la RLS les permite leer. Con la identidad de
-- replica por defecto (`DEFAULT`), Postgres solo envia la clave primaria en
-- la fila anterior, insuficiente para evaluar las politicas que usan
-- `business_id` y `member_id`. `REPLICA IDENTITY FULL` envia la fila
-- anterior completa para que Realtime aplique la RLS tambien en UPDATE y
-- DELETE; el filtro por `business_id` del cliente nunca sustituye la RLS.

ALTER TABLE public.appointments REPLICA IDENTITY FULL;
