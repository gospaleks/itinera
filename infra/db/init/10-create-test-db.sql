-- Creates the database used by the end-to-end test suite.
--
-- Scripts in /docker-entrypoint-initdb.d run exactly once, when the data volume
-- is empty. After `docker compose down -v` this is recreated automatically; on
-- an existing volume it is skipped.
--
-- The e2e suite truncates tables between specs, so it must never be able to
-- reach development data. A separate database — not a schema — makes that
-- impossible rather than merely unlikely.
--
-- Extensions and tables are not created here. Both databases get them from the
-- migrations, so the path under test is the real one.

CREATE DATABASE itinera_test OWNER itinera;
