/**
 * Base Abstract Provider
 * Establishes contract for all modular AI and media verification providers
 */

class BaseProvider {
  constructor(name, config = {}) {
    this.name = name;
    this.config = config;
    this.isReady = false;
  }

  async initialize() {
    this.isReady = true;
    return true;
  }

  async healthCheck() {
    return {
      provider: this.name,
      healthy: this.isReady,
      timestamp: new Date().toISOString(),
    };
  }

  getName() {
    return this.name;
  }
}

module.exports = BaseProvider;
