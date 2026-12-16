/**
 * The environment variables this module uses, shown on the `/environment` page.
 * Set `secret: true` for a value that must never be shown.
 */
const env = [
  {
    key: 'REACTORY_SPEECH_SERVICE_URL',
    description: 'URL of the speech service.',
    defaultValue: 'http://localhost:8765',
  },
  {
    key: 'REACTORY_SPEECH_CATALOGUE_TTL_MS',
    description: 'Time in milliseconds that the list of voices and the service status are cached. 0 turns the cache off.',
    defaultValue: '5000',
  },
];

export default env;
