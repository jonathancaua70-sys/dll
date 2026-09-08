# 7 Alem Auth API + Discord + Aiven MySQL

## Já configurado no `.env` local
- Discord token / client / guild
- MySQL Aiven
- **Sem owner** — qualquer pessoa no servidor pode gerar key

## Subir local
```bash
cd auth-api
npm install
npm start
```

## No Discord
1. Convide o bot (scopes: `bot` + `applications.commands`)
2. Use `/painel` → botões geram key
3. Ou `/genkey dias:30`

## Render — Environment Variables
Copie as mesmas vars do `.env`:
- `DISCORD_TOKEN`
- `DISCORD_CLIENT_ID`
- `DISCORD_GUILD_ID`
- `MYSQL_HOST` `MYSQL_PORT` `MYSQL_USER` `MYSQL_PASSWORD` `MYSQL_DATABASE`
- `MYSQL_SSL=REQUIRED`
- `MYSQL_SSL_REJECT=false`
- `PRODUCT_NAME=7 Alem External`
- `ADMIN_SECRET=...`

## Segurança
Você colou token e senha no chat. **Regenere o token do bot** no Discord Developer Portal e **troque a senha do Aiven** depois.

Qualquer um no servidor consegue criar Lifetime keys — isso é intencional pelo pedido, mas arriscado.
