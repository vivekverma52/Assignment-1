FROM node:18-alpine

WORKDIR /app

# Copy package files first so npm install is cached unless dependencies change
COPY package*.json ./

RUN npm install --production

COPY . .

EXPOSE 3001

CMD ["node", "src/index.js"]
