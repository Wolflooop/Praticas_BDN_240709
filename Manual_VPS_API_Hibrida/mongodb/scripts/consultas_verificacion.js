const database = db.getSiblingDB("db_test_7b");

print("Colecciones y vistas:");
printjson(database.getCollectionNames().sort());

print("Conteo de documentos por colección:");
for (const name of ["col_users_adress", "col_products_reviews",
                    "col_shipment_tracking", "col_logs"]) {
  print(`${name}: ${database.getCollection(name).countDocuments()}`);
}

print("Índices:");
for (const name of ["col_users_adress", "col_products_reviews",
                    "col_shipment_tracking", "col_logs"]) {
  print(`--- ${name} ---`);
  printjson(database.getCollection(name).getIndexes());
}

print("Muestras de las cinco vistas:");
for (const name of ["vw_active_user_addresses", "vw_active_shipments",
                    "vw_product_ratings_summary", "vw_top_verified_reviews",
                    "vw_logs_audit_summary"]) {
  print(`--- ${name} ---`);
  printjson(database.getCollection(name).find().limit(3).toArray());
}
