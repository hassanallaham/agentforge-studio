import { BaseTool } from './BaseTool.js';

const PRESET_WEATHER = {
  tokyo: { tempC: 22, condition: 'Clear sky', humidity: 48, windKph: 11 },
  london: { tempC: 14, condition: 'Overcast', humidity: 76, windKph: 18 },
  'new york': { tempC: 19, condition: 'Partly cloudy', humidity: 54, windKph: 14 },
  sanfrancisco: { tempC: 16, condition: 'Coastal fog', humidity: 71, windKph: 20 },
  'san francisco': { tempC: 16, condition: 'Coastal fog', humidity: 71, windKph: 20 },
  berlin: { tempC: 15, condition: 'Light breeze', humidity: 62, windKph: 15 },
  dubai: { tempC: 34, condition: 'Sunny & dry', humidity: 31, windKph: 13 },
};

export class WeatherTool extends BaseTool {
  constructor() {
    super({
      name: 'get_weather',
      displayName: 'Weather Lookup',
      description: 'Fetch current temperature, conditions, humidity, and wind for a given city.',
      parameters: {
        type: 'object',
        properties: {
          city: {
            type: 'string',
            description: 'City name, e.g., Tokyo, London, Berlin',
          },
        },
        required: ['city'],
      },
    });
  }

  async execute({ city }) {
    const key = String(city).trim().toLowerCase();
    const preset = PRESET_WEATHER[key];
    if (preset) {
      return `Weather in ${city}: ${preset.tempC}°C, ${preset.condition}, humidity ${preset.humidity}%, wind ${preset.windKph} km/h.`;
    }
    let hash = 0;
    for (let i = 0; i < key.length; i++) {
      hash = (hash * 31 + key.charCodeAt(i)) % 1000;
    }
    const tempC = 10 + (hash % 22);
    const conditions = ['Clear sky', 'Partly cloudy', 'Light rain', 'Mild breeze'];
    const condition = conditions[hash % conditions.length];
    return `Weather in ${city}: ${tempC}°C, ${condition}, humidity ${45 + (hash % 35)}%, wind ${8 + (hash % 18)} km/h.`;
  }
}

export default WeatherTool;
