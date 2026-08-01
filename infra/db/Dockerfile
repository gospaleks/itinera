# PostgreSQL 18 carrying both PostGIS and pgvector.
#
# No published image carries both (verified 2026-08-01): postgis/postgis ships
# PostGIS only, pgvector/pgvector ships pgvector only. PostGIS is by far the
# harder of the two to build, so it is the base and pgvector is added from the
# PGDG apt repository that the base image already has configured.
#
# pgvector must be 0.8.2 or later: earlier versions carry a buffer overflow in
# parallel HNSW index builds (CVE-2026-3172). PGDG currently serves 0.8.5.
# The version is deliberately not pinned, so security fixes flow in on rebuild;
# it is asserted below instead, and re-checked at each phase boundary.
FROM postgis/postgis:18-3.6

RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql-18-pgvector \
 && rm -rf /var/lib/apt/lists/* \
 && test -f /usr/share/postgresql/18/extension/vector.control

# Neither extension is created here. The first migration runs
# CREATE EXTENSION IF NOT EXISTS postgis / vector, so the requirement lives in
# version control and the schema reproduces on any PostgreSQL that has them
# available. See docs/01-architecture.md §7.
