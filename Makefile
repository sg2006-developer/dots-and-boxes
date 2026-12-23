.PHONY: install dev test lint bench screenshots docker-build docker-run clean

install:        ## Install dev dependencies (vitest, eslint)
	npm ci

dev:            ## Serve the game at http://localhost:8080
	npm run dev

test:           ## Run unit tests
	npm test

lint:
	npm run lint

bench:          ## AI head-to-head benchmark
	npm run bench

screenshots:    ## Capture docs/screenshots (needs playwright + chromium)
	npm run screenshots

docker-build:
	docker build -t dots-and-boxes .

docker-run:     ## Serve via nginx at http://localhost:8080
	docker run --rm -p 8080:8080 --cpus=2 dots-and-boxes

clean:
	rm -rf node_modules coverage
