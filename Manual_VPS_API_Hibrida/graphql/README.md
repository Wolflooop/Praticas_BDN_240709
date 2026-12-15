# GraphQL

GraphQL no es un proceso/contenedor separado: esta integrado en la API REST mediante `api/src/modules/graphql.ts` y se monta en `POST /graphql`. Se conserva en la carpeta solicitada su SDL exportado desde la version actual del servicio.

## Queries

- `me`: identidad JWT actual.
- `user(id)`: usuario por identificador.
- `products(search, categoryId, limit)`: catalogo.
- `product(id)`: producto individual.
- `orders`: pedidos visibles al actor.
- `order(id)`: pedido individual sujeto a reglas de propiedad.
- `profile(id)`: perfil y domicilios autorizados.
- `reviews(productId, limit)`: resenas de producto.

## Mutations

- `updateMyProfile(nick, givenNames, phone)`.
- `addReview(productId, rating, comment)`.
- `cancelOrder(orderId, reason)`.
- `setOrderStatus(orderId, status)`.

Las operaciones privadas aplican JWT, rol y propiedad. El servicio registra `request_id` y eventos de auditoria SQL/NoSQL segun el codigo actual. El esquema SDL se debe regenerar al modificar el `buildSchema` de `api/src/modules/graphql.ts`.

## Ejemplo de consulta publica

```graphql
query {
  products(limit: 5) {
    id
    name
    current_price
    current_stock
    average_rating
    total_reviews
  }
}
```
