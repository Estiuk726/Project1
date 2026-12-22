import { appDeps } from '../../../../../../server/container';
import { handleConnectionRequestAction } from '../../../../../../server/handlers/social';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return handleConnectionRequestAction(request, appDeps(), id, 'withdraw');
}
