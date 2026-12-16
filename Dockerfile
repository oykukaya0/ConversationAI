FROM node:24-bookworm-slim AS client
WORKDIR /app/dashboard
COPY dashboard/package*.json ./
RUN npm ci
COPY dashboard/ ./
COPY conversation/ /app/conversation/
RUN npm test && npm run build
FROM mcr.microsoft.com/dotnet/sdk:9.0 AS api
WORKDIR /src
COPY dashboard/Server/ ./
RUN dotnet publish -c Release -o /out
FROM mcr.microsoft.com/dotnet/aspnet:9.0
WORKDIR /app
COPY --from=api /out/ .
COPY --from=client /app/conversation/ /app/conversation/
ENV DESK_FILES=/app/conversation ASPNETCORE_URLS=http://+:8080
USER $APP_UID
EXPOSE 8080
ENTRYPOINT ["dotnet","Server.dll"]
