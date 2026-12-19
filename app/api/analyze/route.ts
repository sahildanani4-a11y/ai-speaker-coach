import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI, Type } from '@google/genai';

export async function POST(req: NextRequest) {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: 'Missing GEMINI_API_KEY in environment variables.' },
        { status: 500 }
      );
    }

    const formData = await req.formData();
    const audioFile = formData.get('audio') as Blob | null;
    const topic = (formData.get('topic') as string) || 'General speaking topic';

    if (!audioFile) {
      return NextResponse.json({ error: 'No audio clip provided' }, { status: 400 });
    }

    // Convert audio Blob into base64
    const arrayBuffer = await audioFile.arrayBuffer();
    const base64Audio = Buffer.from(arrayBuffer).toString('base64');
    const mimeType = audioFile.type || 'audio/webm';

    const ai = new GoogleGenAI();

    const prompt = `
You are an elite executive speaking and technical subject-matter coach.
Topic or Prompt: "${topic}"

Listen carefully to the user's recorded audio. Evaluate the speaker objectively on:
1. Speech clarity, pacing, and tone.
2. Frequency and identification of filler words (e.g. "um", "uh", "like", "you know", repeated false-starts).
3. Narrative/logical structure (hook, key points, synthesis).
4. Subject accuracy and depth according to the given prompt.

Provide an accurate transcription of the audio, scores out of 100, identified filler words, concise strengths, areas for improvement, and actionable tips for their next repetition.
`;

    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: mimeType.split(';')[0],
                data: base64Audio,
              },
            },
            { text: prompt },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            transcript: { type: Type.STRING },
            overallScore: { type: Type.NUMBER },
            clarityScore: { type: Type.NUMBER },
            fillerWordsCount: { type: Type.NUMBER },
            fillerWordsDetected: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            structureScore: { type: Type.NUMBER },
            knowledgeScore: { type: Type.NUMBER },
            strengths: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            improvements: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            actionableTips: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: [
            'transcript',
            'overallScore',
            'clarityScore',
            'fillerWordsCount',
            'structureScore',
            'knowledgeScore',
            'strengths',
            'improvements',
          ],
        },
      },
    });

    const textResponse = response.text;
    if (!textResponse) {
      throw new Error('Empty response received from Gemini API');
    }

    const feedbackData = JSON.parse(textResponse);
    return NextResponse.json(feedbackData);
  } catch (err: any) {
    console.error('Coaching API Error:', err);
    return NextResponse.json(
      { error: err.message || 'Failed to analyze speaking sample.' },
      { status: 500 }
    );
  }
}
