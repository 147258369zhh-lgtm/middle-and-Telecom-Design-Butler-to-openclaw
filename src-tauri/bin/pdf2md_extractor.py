import sys
import json
import argparse
import traceback

def main():
    parser = argparse.ArgumentParser(description="Extract PDF to Markdown with page-level granularity using PyMuPDF4LLM")
    parser.add_argument("--pdf", required=True, help="Path to input PDF file")
    parser.add_argument("--out", required=True, help="Path to output JSON file")
    
    args = parser.parse_args()
    
    try:
        import pymupdf4llm
    except ImportError:
        print(json.dumps({"error": "pymupdf4llm not installed in the environment."}))
        sys.exit(1)
        
    try:
        # page_chunks=True returns a list of dictionaries per page
        chunks = pymupdf4llm.to_markdown(doc=args.pdf, page_chunks=True)
        
        # We format it into our desired JSON structure
        output_data = {
            "success": True,
            "pages": []
        }
        
        for c in chunks:
            output_data["pages"].append({
                "page": c.get("metadata", {}).get("page", 0),
                "text": c.get("text", "")
            })
            
        with open(args.out, "w", encoding="utf-8") as f:
            json.dump(output_data, f, ensure_ascii=False, indent=2)
            
        print(json.dumps({"success": True}))
        
    except Exception as e:
        err_msg = traceback.format_exc()
        # Fallback to outputting the error to the file if possible
        try:
            with open(args.out, "w", encoding="utf-8") as f:
                json.dump({"success": False, "error": str(e), "traceback": err_msg}, f)
        except:
            pass
            
        print(json.dumps({"success": False, "error": str(e)}))
        sys.exit(1)

if __name__ == "__main__":
    main()
