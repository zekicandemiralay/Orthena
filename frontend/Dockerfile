FROM node:20-alpine AS builder
WORKDIR /app
# Exactly the versions in the lockfile (the ones the tests ran with).
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:alpine
COPY --from=builder /app/dist /usr/share/nginx/html
# A template: nginx fills in ${TLS_CERT_NAME} from the environment when it starts.
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY security-headers.conf /etc/nginx/security-headers.conf
EXPOSE 443
