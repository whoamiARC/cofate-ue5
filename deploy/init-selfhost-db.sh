#!/bin/sh
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
    -v api_password="$COFATE_DB_API_PASSWORD" -v worker_password="$COFATE_DB_WORKER_PASSWORD" \
    -v auth_password="$COFATE_DB_AUTH_PASSWORD" <<'SQL'
CREATE ROLE cofate_api LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD :'api_password';
CREATE ROLE cofate_worker NOLOGIN;
CREATE ROLE cofate_simulator LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD :'worker_password' IN ROLE cofate_worker;
CREATE ROLE cofate_auth LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD :'auth_password';
CREATE DATABASE cofate_auth OWNER cofate_auth;
\connect cofate_auth
CREATE SCHEMA auth AUTHORIZATION cofate_auth;
ALTER ROLE cofate_auth IN DATABASE cofate_auth SET search_path = auth, public;
SQL
