FROM node:18-alpine

WORKDIR /app

# Copy package files first so npm install is cached unless dependencies change
COPY package*.json ./

RUN npm install

COPY . .

EXPOSE 3000

CMD ["npm", "start"]
