/**
 * Domain bootstrap — eager import of every installed domain profile.
 *
 * Consumers should import this file once at process startup:
 *   import "./domains/bootstrap";
 *
 * Each domain's index.ts calls `registerDomain()` as a side effect, so
 * importing this module populates the registry. Adding a new domain
 * means editing this file (one line) plus creating the domain directory.
 *
 * We keep bootstrap separate from src/domains/index.ts so consumers who
 * only need the types or the resolver don't pay the eager-load cost
 * (important for unit tests that parameterise over a single domain).
 */

// Registered in stability order: load-bearing default first, new
// verticals after.
import "./senior-life";
import "./family-cooking";
import "./retirement-life";
import "./mobile-tutor";
import "./anti-scam";
