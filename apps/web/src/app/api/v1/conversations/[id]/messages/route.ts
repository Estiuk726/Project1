import { appDeps } from '../../../../../../server/container';
import { handleListMessages, handleSendMessage } from '../../../../../../server/handlers/social';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return handleListMessages(request, appDeps(), id);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return handleSendMessage(request, appDeps(), id);
}
