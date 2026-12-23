-- Fase 9: permite que anon resuelva y ejecute las funciones públicas de
-- lectura. Las tablas siguen sin privilegios para anon: el USAGE del esquema
-- solo habilita llamar a las funciones a las que se les concedió EXECUTE.
GRANT USAGE ON SCHEMA public TO anon;
