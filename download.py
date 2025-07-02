#!/usr/bin/env python3
import re
import sys
import time
import json
import requests
from pathlib import Path
from urllib.parse import quote
from typing import List, Tuple, Optional, Set
import logging

# Set up logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

class CPCBDownloader:
    def __init__(self, base_url: str = "https://airquality.cpcb.gov.in/dataRepository/download_file"):
        self.base_url = base_url
        self.session = requests.Session()
        self.session.headers.update({
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
        })
        self.downloaded_count = 0
        self.failed_count = 0
        self.skipped_count = 0
        
    def parse_file_path(self, file_path: str) -> Tuple[str, str, str, str]:
        """
        Parse file path to extract components.
        
        Args:
            file_path: Path like "AQI_hourly/2017/January/CRRI_Mathura_Road_Delhi_IMD_January_2017.xlsx"
            
        Returns:
            Tuple of (year, month, station_name, filename)
        """
        # Split the path: AQI_hourly/YEAR/MONTH/FILENAME
        parts = file_path.strip().split('/')
        if len(parts) != 4:
            raise ValueError(f"Invalid file path format: {file_path}")
            
        _, year, month, filename = parts
        
        # Extract station name from filename
        # Pattern: STATION_NAME_MONTH_YEAR.xlsx
        match = re.match(r'^(.+)_([A-Za-z]+)_(\d{4})\.xlsx$', filename)
        if not match:
            raise ValueError(f"Cannot parse station name from filename: {filename}")
            
        station_name = match.group(1)
        
        return year, month, station_name, filename
    
    def create_download_url(self, file_path: str) -> str:
        """Create the download URL for a given file path."""
        encoded_path = quote(file_path)
        return f"{self.base_url}?file_name={encoded_path}"
    
    def create_local_path(self, year: str, month: str, station_name: str) -> Path:
        """Create the local file path where the file should be saved."""
        # Format: xlsx/station_name/year_month.xlsx
        local_dir = Path("xlsx") / station_name
        local_filename = f"{year}_{month}.xlsx"
        return local_dir / local_filename
    
    def download_file(self, file_path: str, max_retries: int = 3) -> bool:
        """
        Download a single file with retry logic.
        
        Args:
            file_path: Path from files.txt
            max_retries: Maximum number of retry attempts
            
        Returns:
            True if successful, False otherwise
        """
        try:
            year, month, station_name, filename = self.parse_file_path(file_path)
            local_path = self.create_local_path(year, month, station_name)
            
            # Skip if file already exists
            if local_path.exists():
                logger.info(f"Skipping existing file: {local_path}")
                self.skipped_count += 1
                return True
                
            # Brief pause to avoid overwhelming the server
            time.sleep(1)
            
            # Create directory if it doesn't exist
            local_path.parent.mkdir(parents=True, exist_ok=True)
            
            # Create download URL
            download_url = self.create_download_url(file_path)
            
            # Download with retries
            for attempt in range(max_retries):
                try:
                    logger.info(f"Downloading {file_path} (attempt {attempt + 1}/{max_retries})")
                    
                    # Stream download to handle large files
                    response = self.session.get(download_url, stream=True, timeout=30)
                    response.raise_for_status()
                    
                    # Check if response is actually an Excel file
                    content_type = response.headers.get('content-type', '').lower()
                    if 'excel' not in content_type and 'spreadsheet' not in content_type:
                        # Check first few bytes for Excel signature
                        first_chunk = next(response.iter_content(chunk_size=8))
                        if not first_chunk.startswith(b'PK'):  # Excel files are ZIP archives
                            logger.warning(f"File may not be Excel format: {file_path}")
                    
                    # Write file
                    with open(local_path, 'wb') as f:
                        if 'first_chunk' in locals():
                            f.write(first_chunk)
                        for chunk in response.iter_content(chunk_size=8192):
                            if chunk:
                                f.write(chunk)
                    
                    logger.info(f"Successfully downloaded: {local_path}")
                    self.downloaded_count += 1
                    return True
                    
                except requests.exceptions.RequestException as e:
                    logger.warning(f"Attempt {attempt + 1} failed for {file_path}: {e}")
                    if attempt == max_retries - 1:
                        logger.error(f"All attempts failed for {file_path}")
                        self.failed_count += 1
                        return False
                    time.sleep(2 ** attempt)  # Exponential backoff
                    
        except Exception as e:
            logger.error(f"Error processing {file_path}: {e}")
            self.failed_count += 1
            return False
    
    def extract_filepaths_from_json(self, json_file_path: Path) -> List[str]:
        """Extract filepath values from a JSON file."""
        try:
            with open(json_file_path, 'r') as f:
                data = json.load(f)
            
            if data.get('status') == 'success' and 'data' in data:
                filepaths = []
                for item in data['data']:
                    if 'filepath' in item:
                        filepaths.append(item['filepath'])
                return filepaths
            else:
                logger.warning(f"Unexpected JSON structure in {json_file_path}")
                return []
                
        except json.JSONDecodeError as e:
            logger.error(f"JSON decode error in {json_file_path}: {e}")
            return []
        except Exception as e:
            logger.error(f"Error reading {json_file_path}: {e}")
            return []

    def generate_files_list(self, file_list_path: str = "files.txt") -> bool:
        """Generate files.txt by extracting filepaths from all JSON files in raw/*/*."""
        raw_dir = Path('raw')
        
        if not raw_dir.exists():
            logger.error("raw/ directory not found")
            return False
        
        all_filepaths: Set[str] = set()  # Use set to avoid duplicates
        processed_files = 0
        
        logger.info("Generating file list from JSON files in raw/ directory...")
        
        # Iterate through all site directories
        for site_dir in raw_dir.iterdir():
            if not site_dir.is_dir():
                continue
                
            logger.debug(f"Processing {site_dir.name}")
            
            # Iterate through all JSON files in the site directory
            for json_file in site_dir.iterdir():
                if json_file.suffix == '.json':
                    filepaths = self.extract_filepaths_from_json(json_file)
                    all_filepaths.update(filepaths)
                    processed_files += 1
                    
                    if processed_files % 100 == 0:
                        logger.info(f"Processed {processed_files} JSON files, found {len(all_filepaths)} unique filepaths")
        
        # Convert set to sorted list
        sorted_filepaths = sorted(all_filepaths)
        
        # Write to files.txt
        try:
            with open(file_list_path, 'w') as f:
                for filepath in sorted_filepaths:
                    f.write(f"{filepath}\n")
        except Exception as e:
            logger.error(f"Error writing file list: {e}")
            return False
        
        logger.info(f"Generated {file_list_path} with {len(sorted_filepaths)} unique filepaths from {processed_files} JSON files")
        
        # Print some sample filepaths
        if sorted_filepaths:
            logger.info("Sample filepaths:")
            for i, filepath in enumerate(sorted_filepaths[:3]):
                logger.info(f"  {filepath}")
            if len(sorted_filepaths) > 3:
                logger.info(f"  ... and {len(sorted_filepaths) - 3} more")
        
        return True

    def load_file_list(self, file_list_path: str = "files.txt") -> List[str]:
        """Load the list of files to download."""
        try:
            with open(file_list_path, 'r') as f:
                files = [line.strip() for line in f if line.strip()]
            logger.info(f"Loaded {len(files)} files to download")
            return files
        except FileNotFoundError:
            logger.warning(f"File list not found: {file_list_path}. Generating it now...")
            if self.generate_files_list(file_list_path):
                return self.load_file_list(file_list_path)
            else:
                logger.error("Failed to generate file list")
                sys.exit(1)
        except Exception as e:
            logger.error(f"Error reading file list: {e}")
            sys.exit(1)
    
    def download_all(self):
        """Download all files from the list."""
        # Regenerate file list
        logger.info("Regenerating file list...")
        if not self.generate_files_list():
            logger.error("Failed to regenerate file list")
            return
        
        files = self.load_file_list()
        total_files = len(files)
        
        logger.info(f"Starting download of {total_files} files")
        
        start_time = time.time()
        
        for i, file_path in enumerate(files[0:], 0):
            try:
                # Progress info
                progress = (i + 1) / total_files * 100
                elapsed = time.time() - start_time
                rate = (i + 1 - 0) / elapsed if elapsed > 0 else 0
                eta = (total_files - i - 1) / rate if rate > 0 else 0
                
                print(f"\nProgress: {i + 1}/{total_files} ({progress:.1f}%) - "
                      f"Rate: {rate:.2f} files/sec - ETA: {eta/60:.1f} min")
                
                success = self.download_file(file_path)
                    
            except KeyboardInterrupt:
                logger.info(f"\nDownload interrupted by user. Resume with: python download.py --start-from {i}")
                sys.exit(0)
        
        logger.info("Download completed!")

def main():    
    # Create xlsx directory
    Path("xlsx").mkdir(exist_ok=True)
    
    # Initialize downloader
    downloader = CPCBDownloader()
    
    # Start download
    downloader.download_all()

if __name__ == "__main__":
    main()