import { registerHandlers, registerList } from '../handlers.js';
import { materializeRevRecConfigs, getRevRecConfig } from '../../domain/budgets.js';

const SHAPE = { defaults: ['customRevenueRecognitionConfigId', 'customRevenueRecognitionConfigName', 'billingType'] };

registerList('get-all-custom-revenue-recognition-configs', {
  materialize: (db) => materializeRevRecConfigs(db), shape: SHAPE, idKey: 'customRevenueRecognitionConfigId', filters: {},
});

registerHandlers({
  'get-custom-revenue-recognition-config': (a) => getRevRecConfig(a.ctx.db, a.parsed.pathParams.customRevenueRecognitionConfigId),
});
